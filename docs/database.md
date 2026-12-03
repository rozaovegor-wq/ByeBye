# ByeBye — схема базы данных

Версия 0.1, 2 декабря 2026. База — PostgreSQL. Требования — в `docs/spec.md`.

Общие правила:
- первичные ключи `id` — UUID;
- у каждой таблицы есть `created_at` и `updated_at` (timestamptz, UTC); ниже они не повторяются;
- деньги — целые числа в тенге (`bigint`), поле с суффиксом `_kzt`;
- тексты интерфейса не хранятся в базе; названия из справочников хранятся на трёх языках (`name_kz`, `name_ru`, `name_en`);
- поля, помеченные 🔒, хранятся зашифрованными (шифрование на уровне приложения, ключ вне базы).

## Схема связей

```
users ─┬─< sessions
       ├─< otp_codes (по номеру телефона)
       ├── buyer_settings
       ├─< favorites >── tours
       ├─< orders >── tours
       ├─< push_tokens
       └── operator_members >── operators ─┬─< operator_documents
                                           ├─< tours ─< tour_photos
                                           └─< payouts

orders ─┬─< order_travelers
        ├─< payments ─< payment_events
        ├── reviews
        ├─< order_status_history
        └── disputes

chats ─< chat_messages ─< chat_attachments
chats >── users (покупатель), operators (или поддержка)

cities, destinations — справочники
admin_users ─< audit_log
settings — настройки платформы (ставка сбора, сроки)
```

---

## 1. Пользователи и вход

### users
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| phone | text, уникальный | В формате `+77001234567` |
| name | text | «Как к вам обращаться» |
| language | enum `kz`,`ru`,`en` | Язык интерфейса |
| home_city_id | uuid → cities | Город вылета по умолчанию |
| status | enum `active`,`blocked`,`deleted` | |
| terms_accepted_at | timestamptz | Когда принял условия |
| deleted_at | timestamptz, null | Удаление аккаунта: персональные данные обезличиваются |

### otp_codes
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| phone | text | |
| code_hash | text | Хеш кода, сам код не хранится |
| expires_at | timestamptz | +5 минут |
| attempts | int | Не больше 5 |
| consumed_at | timestamptz, null | |

### sessions
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| user_id | uuid → users | |
| refresh_token_hash | text | |
| device | text | Модель и ОС для списка устройств |
| expires_at | timestamptz | |
| revoked_at | timestamptz, null | |

### push_tokens
| Поле | Тип | Описание |
| --- | --- | --- |
| user_id | uuid → users | |
| token | text, уникальный | Токен Expo / FCM / APNs |
| platform | enum `ios`,`android` | |

### buyer_settings
| Поле | Тип | Описание |
| --- | --- | --- |
| user_id | uuid → users, PK | |
| notify_new_tours | bool | «Новые горящие туры» |
| notify_favorites | bool | «Снижение цены в избранном» |
| notify_orders | bool | «Статус брони и сообщения» |
| saved_filters | jsonb | Фильтры поиска для уведомлений о новых турах |
| last_new_tours_push_at | timestamptz, null | Ограничение частоты |

---

## 2. Операторы

### operators
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| company_name | text | Как в документах |
| bin | char(12), уникальный | БИН |
| status | enum `draft`,`pending_review`,`approved`,`rejected`,`suspended` | |
| rejection_reason | text, null | |
| offer_accepted_at | timestamptz | Принял договор оферты |
| approved_at | timestamptz, null | Начало «срока на платформе» |
| insurance_valid_until | date, null | Из проверенного полиса; без действующего полиса туры скрыты |
| payout_details | jsonb 🔒 | Реквизиты для выплат |
| rating_avg | numeric(2,1), null | Кешированная статистика, пересчитывается фоновой задачей |
| reviews_count | int | |
| tours_sold | int | |
| cancel_rate | numeric(4,3) | Доля отменённых оператором |
| response_time_median_sec | int, null | Среднее время ответа в чате |

### operator_members
Связь пользователей с компанией. На старте один пользователь на компанию, но таблица позволяет добавить сотрудников.
| Поле | Тип | Описание |
| --- | --- | --- |
| operator_id | uuid → operators | |
| user_id | uuid → users | |
| role | enum `owner`,`staff` | |

### operator_documents
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| operator_id | uuid → operators | |
| kind | enum `registration`,`license`,`insurance`,`bank_details` | 4 документа |
| file_key | text | Путь в закрытом хранилище файлов |
| valid_until | date, null | Для полиса |
| status | enum `uploaded`,`approved`,`rejected` | |
| reviewed_by | uuid → admin_users, null | |
| reviewed_at | timestamptz, null | |
| rejection_reason | text, null | |

Новая версия документа — новая строка; старые сохраняются для истории.

---

## 3. Справочники

### cities — города вылета
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| name_kz, name_ru, name_en | text | |
| is_featured | bool | Алматы, Астана, Шымкент — в быстром переключателе |
| sort_order | int | |

### destinations — направления
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| country_name_kz/ru/en | text | Турция |
| resort_name_kz/ru/en | text, null | Анталья |
| search_text | tsvector | Для поиска «Куда» на всех языках |

---

## 4. Туры

### tours
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| operator_id | uuid → operators | |
| status | enum `draft`,`moderation`,`changes_requested`,`on_sale`,`sold_out`,`expired`,`withdrawn` | |
| moderation_comment | text, null | Комментарий при возврате на доработку |
| destination_id | uuid → destinations | |
| departure_city_id | uuid → cities | |
| hotel_name | text | |
| hotel_stars | smallint 1–5 | |
| departure_date | date | |
| return_date | date | |
| nights | smallint | Вычисляется из дат |
| meal_plan | enum `none`,`breakfast`,`half_board`,`all_inclusive` | |
| included | text[] | Коды пунктов «Что входит»: `flight`,`hotel`,`meals`,`transfer`,`insurance`,`visa` |
| included_custom | text, null | Свой пункт |
| description | text, null | |
| operator_price_kzt | bigint | Цена оператора за человека |
| fee_rate | numeric(5,4) | Ставка сбора на момент публикации, 0.0400 |
| buyer_price_kzt | bigint | `round(operator_price × (1 + fee_rate))` |
| seats_total | smallint | |
| seats_reserved | smallint | Занято оплаченными и удержанными заказами; `seats_reserved ≤ seats_total` (ограничение в базе) |
| offer_valid_until | timestamptz | «Действует до» |
| views_count | int | |
| copied_from_tour_id | uuid → tours, null | «Повторить на другие даты» |
| published_at | timestamptz, null | |

Индексы: `(status, departure_city_id, departure_date)` для ленты; `(operator_id, status)` для кабинета; по `buyer_price_kzt`, `meal_plan`, `hotel_stars` для фильтров.

### tour_photos
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| tour_id | uuid → tours | |
| file_key | text | |
| position | smallint | 0 — главное фото на карточке |

### tour_price_history
Нужна для «Цена снизилась на 20 000 ₸» в избранном.
| Поле | Тип | Описание |
| --- | --- | --- |
| tour_id | uuid → tours | |
| buyer_price_kzt | bigint | |
| changed_at | timestamptz | |

### favorites
| Поле | Тип | Описание |
| --- | --- | --- |
| user_id | uuid → users | PK вместе с tour_id |
| tour_id | uuid → tours | |
| price_when_added_kzt | bigint | Для расчёта снижения цены |

---

## 5. Заказы и деньги

### orders
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| number | bigint, уникальный | Номер заказа для людей («заказ № 100245») |
| buyer_id | uuid → users | |
| tour_id | uuid → tours | |
| operator_id | uuid → operators | Копия для быстрых выборок |
| status | enum `created`,`payment_failed`,`awaiting_operator`,`confirmed`,`rejected`,`expired`,`cancelled_by_operator`,`cancelled_by_buyer`,`completed` | |
| travelers_count | smallint 1–6 | |
| operator_price_kzt | bigint | За человека, на момент покупки |
| buyer_price_kzt | bigint | За человека, на момент покупки |
| fee_rate | numeric(5,4) | |
| total_kzt | bigint | Итого к оплате |
| operator_amount_kzt | bigint | К выплате оператору |
| fee_amount_kzt | bigint | Сбор платформы |
| payment_deadline_at | timestamptz | created + 15 мин |
| operator_deadline_at | timestamptz, null | Время удержания денег + 30 мин |
| confirmed_at | timestamptz, null | |
| rejection_reason | text, null | |
| completed_at | timestamptz, null | |

Индексы: `(status, operator_deadline_at)` для планировщика; `(buyer_id, created_at)`; `(operator_id, status)`.

### order_travelers
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| order_id | uuid → orders | |
| position | smallint | 1 — первый турист |
| full_name | text | Имя и фамилия первого туриста, как в паспорте |

Паспортные данные в базе отдельными полями не хранятся: оператор запрашивает их в чате (ТЗ, раздел 3.10).

### order_status_history
| Поле | Тип | Описание |
| --- | --- | --- |
| order_id | uuid → orders | |
| from_status, to_status | text | |
| actor | enum `buyer`,`operator`,`admin`,`system` | |
| actor_id | uuid, null | |
| comment | text, null | |
| at | timestamptz | |

### payments
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| order_id | uuid → orders | |
| provider | text | Код платёжного провайдера (`mock` в разработке) |
| method | enum `card`,`kaspi`,`apple_pay`,`google_pay` | Способ оплаты; Kaspi Red не принимается |
| provider_payment_id | text, уникальный | |
| idempotency_key | text, уникальный | Защита от двойного списания |
| status | enum `pending`,`held`,`captured`,`released`,`refunded`,`partially_refunded`,`failed` | |
| amount_kzt | bigint | |
| refunded_kzt | bigint | |

### payment_events — журнал от провайдера
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| payment_id | uuid → payments | |
| type | text | held, captured, refunded, failed… |
| raw | jsonb | Исходное уведомление (без данных карты) |
| received_at | timestamptz | |

### payouts — выплаты оператору
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| operator_id | uuid → operators | |
| order_id | uuid → orders | |
| amount_kzt | bigint | |
| status | enum `pending`,`sent`,`paid`,`on_hold`,`failed`,`clawed_back` | `on_hold` — «Удержать из выплат» |
| scheduled_at | timestamptz | Зависит от правила выплат (вопрос 5 в ТЗ) |
| paid_at | timestamptz, null | |

### disputes — жалобы и споры
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| order_id | uuid → orders, null | |
| opened_by | enum `buyer`,`operator`,`system` | `system` — при отмене подтверждённой брони |
| reason | text | |
| status | enum `open`,`resolved_refund`,`resolved_no_refund`,`closed` | |
| assigned_admin_id | uuid → admin_users, null | |
| resolution_comment | text, null | |

### reviews
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| order_id | uuid → orders, уникальный | Один отзыв на заказ |
| operator_id | uuid → operators | |
| author_id | uuid → users | |
| rating | smallint 1–5 | |
| tags | text[] | `as_described`,`fast_reply`,`polite`,`helpful` |
| text | text, null | |
| status | enum `published`,`hidden` | Администратор может скрыть |

---

## 6. Чат

### chats
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| kind | enum `buyer_operator`,`support` | |
| buyer_id | uuid → users | Для поддержки — пользователь, который обратился |
| operator_id | uuid → operators, null | |
| context_tour_id | uuid → tours, null | Тур в шапке |
| context_order_id | uuid → orders, null | Заказ в шапке (важнее тура) |
| last_message_at | timestamptz | Для сортировки списка |
| buyer_last_read_at | timestamptz, null | Счётчик непрочитанных |
| operator_last_read_at | timestamptz, null | |

Уникальность: одна пара `(buyer_id, operator_id)` для `buyer_operator`; один чат `support` на пользователя.

### chat_messages
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| chat_id | uuid → chats | |
| sender_kind | enum `buyer`,`operator`,`support`,`system` | |
| sender_user_id | uuid, null | |
| text | text, null | |
| system_event | text, null | Например `order_confirmed` — текст подставляется на языке читателя |
| flagged | bool | Похоже на контакт вне платформы |
| sent_at | timestamptz | |

### chat_attachments
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| message_id | uuid → chat_messages | |
| file_key | text | Закрытое хранилище, файл зашифрован (может содержать фото паспорта) |
| mime | text | |
| size_bytes | int | |
| delete_after | timestamptz, null | Автоудаление через 90 дней после поездки |

---

## 7. Админка и служебное

### admin_users
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| email | text, уникальный | |
| password_hash | text | |
| totp_secret | text 🔒 | Двухфакторная проверка |
| role | enum `admin`,`moderator`,`support`,`finance` | |
| status | enum `active`,`disabled` | |

### audit_log
| Поле | Тип | Описание |
| --- | --- | --- |
| id | uuid | |
| actor_kind | enum `admin`,`user`,`system` | |
| actor_id | uuid, null | |
| action | text | `operator.approve`, `tour.publish`, `passport.view`, `payment.refund`… |
| target_type, target_id | text, uuid | |
| details | jsonb | |
| at | timestamptz | |

### settings
| Ключ | Значение по умолчанию |
| --- | --- |
| fee_rate | 0.04 |
| operator_response_minutes | 30 |
| payment_timeout_minutes | 15 |
| low_seats_threshold | 3 |
| payout_rule | `on_confirm` — решено: выплата оператору сразу при поступлении денег (варианты на будущее: `after_departure`, `split`) |
| insurance_warning_days | 14 |

---

## 8. Фоновые задачи (планировщик)

| Задача | Частота | Что делает |
| --- | --- | --- |
| Истечение срока оператора | каждую минуту | Заказы `awaiting_operator` с прошедшим `operator_deadline_at` → `expired`, снять холд, освободить места, уведомить |
| Напоминание оператору | каждую минуту | За 10 минут до срока — push |
| Неоплаченные заказы | каждую минуту | `created` старше 15 минут → отмена |
| Истечение предложений | каждую минуту | `on_sale` с прошедшим `offer_valid_until` → `expired` |
| Завершение поездок | раз в час | `confirmed` после `return_date` → `completed`, предложить отзыв |
| Выплаты | сразу при подтверждении + повтор неудачных раз в 10 минут | Отправить оператору его долю; при сплит-платеже провайдер делает это сам |
| Удаление вложений | раз в день | Удалить вложения чата с прошедшим `delete_after` |
| Статистика операторов | раз в час | Пересчитать рейтинг, отмены, время ответа |
| Полисы | раз в день | Предупреждения и скрытие туров при истёкшем полисе |
| Уведомления по избранному | при изменении тура | Снижение цены, мало мест, тур закончился |
| Новые туры по фильтрам | раз в день | Подборка для покупателей с включённым уведомлением |
