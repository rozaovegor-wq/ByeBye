# ByeBye

Мобильное приложение горящих туров (Казахстан): покупатели, туроператоры, веб-админка.

## Документы
- `docs/plan.md` — план совместной разработки.
- `docs/spec.md` — техническое задание: правила, экраны, открытые вопросы.
- `docs/database.md` — схема базы данных.
- `docs/api.md` — описание API.
- `prototype/` — прототип из 20 экранов на трёх языках.

## Код
- `apps/api/` — сервер (этап 2). Как запустить — `apps/api/README.md`.
- `apps/mobile/` — приложение для iPhone и Android: покупатель и кабинет оператора (этапы 3–4). Как запустить — `apps/mobile/README.md`.
- `apps/admin/` — веб-админка для сотрудников (этап 4). Как запустить — `apps/admin/README.md`.

## Технологии
Приложение — React Native (Expo), сервер — Node.js + TypeScript + PostgreSQL, админка — React + Vite. Всё на TypeScript.
