# ByeBye — описание API

Версия 0.1, 2 декабря 2026. Требования — `docs/spec.md`, данные — `docs/database.md`.

## Общие правила

- REST + JSON, базовый адрес `/api/v1`. Чат и живые статусы — WebSocket `/ws`.
- Авторизация мобильного приложения: `Authorization: Bearer <access_token>` (срок 15 минут) + обновление по refresh-токену (30 дней).
- Админка: отдельный вход `/api/admin/v1/auth/login` → токен сотрудника (`Authorization: Bearer`, 12 часов), двухфакторная проверка кодом из приложения-аутентификатора.
- Язык ответа: заголовок `Accept-Language: kz | ru | en`. Названия городов, направлений и системные сообщения приходят на этом языке.
- Деньги — целые числа в тенге (`416000`), даты — ISO 8601 в UTC.
- Списки — постраничные: `?cursor=…&limit=20`, в ответе `{ items: [...], nextCursor: "…" | null }`.
- Ошибки: HTTP-код + `{ error: { code: "TOUR_SOLD_OUT", message: "…" } }`. `message` — на языке запроса, `code` — для логики приложения.
- Запросы, создающие оплату, принимают заголовок `Idempotency-Key`.
- Значки: 👤 — нужен вход; 🧳 — нужен режим оператора (пользователь — участник одобренного оператора).

---

## 1. Вход и аккаунт

| Метод | Путь | Описание |
| --- | --- | --- |
| POST | `/auth/otp/request` | `{ phone }` → отправить SMS. Ответ `{ resendAfterSec: 45 }`. Ошибка `OTP_RATE_LIMIT` |
| POST | `/auth/otp/verify` | `{ phone, code, termsAccepted }` → `{ accessToken, refreshToken, user, isNew }`. `isNew: true` → показать шаг «Как к вам обращаться?». Ошибки `OTP_INVALID`, `OTP_EXPIRED`, `OTP_TOO_MANY_ATTEMPTS` |
| POST | `/auth/refresh` | `{ refreshToken }` → новая пара токенов |
| POST | `/auth/logout` 👤 | Отозвать текущую сессию |
| GET | `/me` 👤 | Профиль: имя, телефон, язык, город, счётчики (поездки, избранное), `operator` (если есть: id, статус, название) |
| PATCH | `/me` 👤 | `{ name?, language?, homeCityId? }` |
| DELETE | `/me` 👤 | Удалить аккаунт (обезличивание). Ошибка `HAS_ACTIVE_ORDERS`, если есть незавершённые заказы |
| GET / PATCH | `/me/notifications` 👤 | `{ newTours, favorites, orders }` |
| PUT | `/me/saved-filters` 👤 | Фильтры для уведомлений о новых турах |
| POST | `/me/push-tokens` 👤 | `{ token, platform }` |

## 2. Справочники

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/cities` | Города вылета, `isFeatured` для быстрого переключателя |
| GET | `/destinations?q=тур` | Подсказки для поля «Куда» |
| GET | `/config` | Публичные настройки: `paymentMethods` (доступные способы оплаты), `feeRate`, `operatorResponseMinutes`, `lowSeatsThreshold`, ссылки на документы |

## 3. Туры (покупатель)

### GET `/tours` — лента и поиск
Параметры:
| Параметр | Пример | Описание |
| --- | --- | --- |
| `fromCityId` | uuid | Город вылета (обязательно) |
| `q` / `destinationId` | `Турция` | Куда |
| `when` | `today_tomorrow` \| `week` \| `two_weeks` \| `any` | Когда вылет |
| `travelers` | `2` | Свободно не меньше мест |
| `maxPrice` | `500000` | Цена для покупателя за человека |
| `meals` | `breakfast,all_inclusive` | Питание |
| `stars` | `4,5` | Звёзды |
| `minRating` | `4.5` | Рейтинг оператора |
| `sort` | `departure` \| `ending_soon` \| `price` | Сортировка |

Элемент списка (карточка):
```json
{
  "id": "…",
  "photoUrl": "https://…",
  "destination": { "country": "Турция", "resort": "Анталья" },
  "nights": 7,
  "departureDate": "2026-12-05",
  "mealPlan": "all_inclusive",
  "hotelStars": 5,
  "buyerPriceKzt": 416000,
  "seatsLeft": 3,
  "offerValidUntil": "2026-12-02T13:00:00Z",
  "isFavorite": true,
  "operator": { "id": "…", "name": "…", "ratingAvg": 4.8, "toursSold": 126, "isNew": false }
}
```

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/tours/{id}` | Полная карточка: фото, даты, отель, «что входит», описание, оператор со статистикой (`yearsOnPlatform`, `responseTimeMedianSec`, `cancelRate`), `availability`: `available` \| `sold_out` \| `expired` \| `withdrawn`. Засчитывает просмотр |
| GET | `/tours/{id}/similar` | «Показать похожие туры» |
| GET | `/operators/{id}` | Публичный профиль оператора |
| GET | `/operators/{id}/reviews` | Отзывы, постранично |

## 4. Избранное

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/favorites` 👤 | Карточки + `priceDropKzt` (снижение с момента добавления), `availability` |
| PUT | `/favorites/{tourId}` 👤 | Добавить |
| DELETE | `/favorites/{tourId}` 👤 | Убрать |

## 5. Заказы (покупатель)

| Метод | Путь | Описание |
| --- | --- | --- |
| POST | `/orders/quote` 👤 | `{ tourId, travelers }` → актуальная цена и итог. Используется на экране бронирования |
| POST | `/orders` 👤 | `{ tourId, travelers, expectedTotalKzt, firstTravelerName, paymentMethod: "card" \| "kaspi" \| "apple_pay" \| "google_pay" }` + `Idempotency-Key`. Создаёт заказ `created` и платёж. Ответ `{ order, payment: { redirectUrl } }` — страница оплаты провайдера. Ошибки `TOUR_UNAVAILABLE`, `NOT_ENOUGH_SEATS`, `PRICE_CHANGED` (с новой ценой) |
| GET | `/orders?tab=upcoming\|past` 👤 | Мои заказы |
| GET | `/orders/{id}` 👤 | Детали: статус, таймер `operatorDeadlineAt`, суммы, туристы, тур, `canReview` |
| POST | `/orders/{id}/cancel` 👤 | Отмена покупателем, пока оператор не подтвердил: холд снимается, места освобождаются, оператору — уведомление. Ошибка `ORDER_WRONG_STATUS` после подтверждения |
| POST | `/orders/{id}/review` 👤 | `{ rating: 1–5, tags: ["as_described", "fast_reply", "polite", "helpful"], text? }`. Ошибки `ORDER_NOT_COMPLETED`, `REVIEW_EXISTS` |

После возврата с платёжной страницы приложение открывает экран «Оплата прошла» и следит за статусом заказа через WebSocket (событие `order.updated`).

## 6. Чат

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/chats?as=buyer\|operator` 👤 | Список: собеседник, контекст (тур/заказ), последнее сообщение, `unreadCount`. `as=operator` — чаты компании с покупателями |
| GET | `/chats/{id}` 👤 | Один чат с шапкой (тур или заказ) |
| POST | `/chats` 👤 | `{ operatorId, tourId? }` → найти или создать чат («Написать оператору») |
| GET | `/chats/support` 👤 | Чат поддержки (создаётся при первом обращении) |
| GET | `/chats/{id}/messages?before=…` 👤 | История, постранично |
| POST | `/chats/{id}/messages` 👤 | `{ text?, fileIds? }` — файлы сначала загружаются через `/uploads?purpose=chat_attachment` |
| POST | `/chats/{id}/read` 👤 | Отметить прочитанным |
| POST | `/uploads?purpose=tour_photo\|operator_document\|chat_attachment` 👤 | Загрузка файла (multipart, поле `file`, до 10 МБ; JPEG, PNG, WebP, HEIC, PDF) → `{ id, url }`. Документы и вложения чата хранятся зашифрованными |
| GET | `/files/{id}` | Выдача файла с проверкой прав: фото туров — всем, документы — оператору и админке, вложения — участникам чата и админке (с записью в журнал) |

### WebSocket `/ws`
Подключение с access-токеном. События от сервера:
| Событие | Данные |
| --- | --- |
| `chat.message` | Новое сообщение |
| `chat.read` | Собеседник прочитал |
| `order.updated` | Новый статус заказа (покупателю и оператору) |
| `operator.order_new` | Новая заявка оператору |

## 7. Оператор: регистрация и профиль

| Метод | Путь | Описание |
| --- | --- | --- |
| POST | `/operator/application` 👤 | `{ companyName, bin }` → черновик заявки. Ошибка `BIN_INVALID`, `BIN_TAKEN` |
| PUT | `/operator/application/documents/{kind}` 👤 | `{ fileId, validUntil? }`; `kind`: `registration`, `license`, `insurance`, `bank_details`. Так же загружается новый полис у работающего оператора |
| POST | `/operator/application/submit` 👤 | `{ offerAccepted: true }`. Ошибка `DOCUMENTS_MISSING` |
| GET | `/operator` 👤 | Статус заявки или кабинета, документы со статусами, статистика, предупреждения (полис) |

## 8. Оператор: туры

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/operator/tours?status=…` 🧳 | Мои туры + счётчики по статусам, проданные места, просмотры |
| POST | `/operator/tours` 🧳 | Создать черновик |
| GET | `/operator/tours/{id}` 🧳 | |
| PATCH | `/operator/tours/{id}` 🧳 | Изменить. Для тура в продаже некоторые поля отправляют его на модерацию (вопрос 2 в ТЗ) |
| POST | `/operator/tours/{id}/submit` 🧳 | «Опубликовать» → модерация. Ошибки валидации по полям, `INSURANCE_EXPIRED`, `OPERATOR_NOT_APPROVED` |
| POST | `/operator/tours/{id}/withdraw` 🧳 | Снять с продажи |
| POST | `/operator/tours/{id}/copy` 🧳 | «Повторить на другие даты» → новый черновик |
| GET | `/operator/price-preview?price=400000` 🧳 | `{ buyerPriceKzt: 416000 }` (приложение может считать само, но источник правды — сервер) |

Тело тура:
```json
{
  "destinationId": "…", "departureCityId": "…",
  "hotelName": "…", "hotelStars": 5,
  "departureDate": "2026-12-05", "returnDate": "2026-12-12",
  "mealPlan": "all_inclusive",
  "included": ["flight", "hotel", "meals", "transfer"], "includedCustom": null,
  "description": "…",
  "operatorPriceKzt": 400000,
  "seatsTotal": 5,
  "offerValidUntil": "2026-12-02T13:00:00Z",
  "photoFileIds": ["…", "…"]
}
```

## 9. Оператор: заявки и выплаты

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/operator/orders?tab=pending\|confirmed\|completed` 🧳 | Заявки: тур, туристов, имя покупателя («Айдар Н.»), `operatorAmountKzt`, `operatorDeadlineAt` |
| GET | `/operator/orders/{id}` 🧳 | Детали заказа. Паспортные данные оператор получает в чате |
| POST | `/operator/orders/{id}/confirm` 🧳 | Подтвердить. Ошибка `DEADLINE_PASSED` |
| POST | `/operator/orders/{id}/reject` 🧳 | `{ reason }` — отказ, автоматический возврат |
| POST | `/operator/orders/{id}/cancel` 🧳 | `{ reason }` — отмена подтверждённой брони, открывает спор |
| POST | `/operator/orders/{id}/chat` 🧳 | «Написать покупателю»: чат с покупателем этого заказа → `{ id }` |
| GET | `/operator/payouts?month=2026-11` 🧳 | Сумма за месяц, история выплат |

## 10. Платёжный провайдер (вебхуки)

| Метод | Путь | Описание |
| --- | --- | --- |
| POST | `/webhooks/payments/{provider}` | Уведомления о платеже. Проверка подписи, идемпотентная обработка: `held` → заказ `awaiting_operator`, резерв мест, таймер; `failed` → `payment_failed`; `refunded` → обновить платёж |

Платёжный модуль — интерфейс с методами `createPayment` (холд), `capture`, `release`, `refund`, `payout` (`apps/api/src/providers/payments.ts`). В разработке используется заглушка `mock`: страница оплаты `/api/v1/mock-pay/{paymentId}` с кнопками «Оплатить» и «Отказ банка» присылает серверу подписанное уведомление так же, как настоящий провайдер. В продакшене эта страница отключена.

## 11. Админка (`/api/admin/v1`)

| Метод | Путь | Описание |
| --- | --- | --- |
| POST | `/auth/login`, `/auth/2fa`, `/auth/logout` | Вход сотрудника |
| GET | `/dashboard` | Продано за неделю, сбор за неделю, активные операторы, брони без ответа |
| GET | `/operators?status=pending_review` | Заявки операторов |
| GET | `/operators/{id}` | Данные и документы (ссылки на файлы с коротким сроком действия) |
| POST | `/operators/{id}/approve` | Одобрить |
| POST | `/operators/{id}/reject` | `{ reason }` |
| POST | `/operators/{id}/reset-decision` | «Отменить решение» |
| POST | `/operators/{id}/suspend` | Приостановить, скрыть туры |
| GET | `/tours?status=moderation&operatorId=` | Туры по статусу (и оператору) |
| GET | `/tours/{id}` | Один тур со всеми полями |
| POST | `/tours/{id}/publish` | Опубликовать |
| POST | `/tours/{id}/request-changes` | `{ comment }` — вернуть на доработку |
| POST | `/tours/{id}/withdraw` | Снять с продажи |
| GET | `/disputes?status=open` | Жалобы и споры |
| GET | `/disputes/{id}` | Спор + заказ |
| GET | `/disputes/{id}/chat` | Переписка покупателя с оператором (просмотр пишется в журнал) |
| POST | `/disputes/{id}/hold-payout` | «Удержать из выплат» |
| POST | `/disputes/{id}/refund` | `{ amountKzt }` — возврат покупателю |
| POST | `/disputes/{id}/close` | `{ resolution, comment }` |
| GET | `/payments?status=…` | Платежи: сумма покупателя, доля оператора, сбор, статус |
| POST | `/payments/{id}/refund` | Ручной возврат |
| GET | `/support/chats`, POST `/support/chats/{id}/messages` | Чат поддержки |
| GET | `/users?phone=…`, POST `/users/{id}/block` | Пользователи |
| GET | `/audit-log` | Журнал действий |
| GET / PATCH | `/settings` | Ставка сбора, сроки (только роль `admin`) |
| POST | `/documents/{id}/approve`, `/documents/{id}/reject` | Проверка нового документа работающего оператора (например, продлённого полиса) |
| POST | `/payouts/{id}/release` | Снять удержание с выплаты и отправить её |
| POST | `/reviews/{id}/hide` | Скрыть или вернуть отзыв |
| POST | `/auth/2fa/setup`, `/auth/2fa/enable` | Включение двухфакторной проверки |
