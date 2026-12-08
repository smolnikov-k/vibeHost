# VibeHosting

VibeHosting - open-source платформа для публикации статических сайтов с ИИ-студией **Ameli Studio**, деплоем архивов и GitHub-репозиториев, авторизацией через Яндекс ID, встроенной аналитикой, формами, кастомными доменами и биллингом ЮKassa.

## Ключевые возможности

- **Ameli Studio (встроенная ИИ-студия):** генерация сайтов по описанию, диалоговые правки кода в изолированных черновиках (`drafts/`), автоматическое исправление битых архивов (AutoFix), встроенный SEO-аудит по 10 правилам и real-time обновления через Centrifugo v6.
- **Авторизация:** классическая регистрация/вход по email с подтверждением и **Яндекс ID OAuth 2.0 (PKCE S256)**.
- **Деплой и отказоустойчивое хранение:**
  - Загрузка `.zip`, `.tar.gz`, `.tgz` с автосборкой (`package.json` -> `npm run build`) или автоподъёмом статики (`dist/`, `build/`, `out/`, `public/`).
  - Деплой из публичных GitHub-репозиториев.
  - Изолированный воркер `vibe-deploy-worker` на базе BullMQ (Redis) без блокировки API.
  - Серверные 301/302-редиректы (`_redirects` в корне сайта, редактор в настройках проекта и в Ameli Studio) с компиляцией в Nginx `map`, сохранением query-параметров и переносом правил между деплоями.
  - Защита корневых директорий (`safe-fs`), сохранение резервных копий и исходных архивов версий (`v1..vN`), автоматический 15-минутный self-healing реконсилятор (`site-reconciler`) и проверка целостности в `/api/health`.
- **Продукт и монетизация:**
  - Публикация на `slug.hostingvibe.ru` и подключение кастомных доменов с автовыпуском SSL (Let's Encrypt).
  - Встроенная аналитика просмотров, приём заявок с форм (`vibe-forms.js`) с пересылкой в Telegram, визуальные патчи и GrapesJS-редактор, QR-генератор, реферальная программа, блог, тёмная тема и админ-панель.
  - Подписки PRO и пакеты ИИ-кредитов через ЮKassa (включая рекуррентные продления).

## Структура проекта

```text
.
├── backend/
│   ├── docs/runbooks/       # Операционные заметки
│   ├── prisma/              # Схема БД и миграции PostgreSQL
│   ├── scripts/sql/
│   └── src/
│       ├── __tests__/       # Vitest тесты
│       ├── app/             # Конфигурация Express, CORS, rate-limits
│       ├── routes/          # API (auth, projects, deploy, ameli, billing, admin, health)
│       ├── services/        # Деплой, Ameli AI, бэкапы, self-healing, ЮKassa, почта
│       ├── utils/           # safe-fs, zip, limits, shell
│       └── workers/         # BullMQ deploy-worker
├── frontend/                # Next.js 16 (App Router, Tailwind CSS, dark mode)
├── docs/                    # Архитектура, структура и эксплуатация
├── scripts/                 # Мониторинг, бэкапы, smoke-test, деплой
├── support-bot/             # Telegram-бот поддержки
├── ecosystem.config.js      # PM2-топология (backend, deploy-worker, frontend, support-bot)
└── nginx-hostingvibe.ru     # Шаблон конфигурации Nginx + wildcard SSL + Centrifugo WS
```

## Локальный запуск и тесты

### 1. Backend и Deploy Worker

Требования: PostgreSQL, Redis, Node.js 20+, заполненный `backend/.env`.

```bash
cd backend
cp .env.example .env
npm install
npm run db:generate
npm run db:migrate
npm run build
npm test
```

В dev-режиме:

```bash
npm run dev
```

По умолчанию backend слушает `127.0.0.1:7001`. Для обработки очереди деплоев запускается воркер `dist/workers/deploy-worker.js` (см. [`ecosystem.config.js`](./ecosystem.config.js)).

### 2. Frontend

```bash
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://127.0.0.1:7001/api npm run dev
```

По умолчанию frontend стартует на `http://localhost:7002`.

### 3. Быстрая проверка

```bash
curl http://127.0.0.1:7001/api/health
curl http://127.0.0.1:7001/api/gallery
```

## Конфигурация и секреты

- Все секреты (`JWT_SECRET`, `DATABASE_URL`, `SMTP_*`, `YOOKASSA_*`, `AMELI_AI_*`, `CENTRIFUGO_*`, `YANDEX_OAUTH_*`, `TELEGRAM_*`, `SERVER_IP`) задаются исключительно через переменные окружения / `backend/.env`.
- Полный шаблон переменных: [`backend/.env.example`](./backend/.env.example).
- Скрипт `scripts/monitor.sh` требует `VIBE_TELEGRAM_BOT_TOKEN` и `VIBE_TELEGRAM_CHAT_ID` в окружении.

## Лицензия и обязательное условие (Ameli Attribution)

Проект распространяется по лицензии **VibeHosting License (MIT with Mandatory Ameli Article Attribution)** - см. [`LICENSE`](./LICENSE).

Вы можете свободно использовать, модифицировать и разворачивать код, но при любом **публичном, коммерческом, клиентском или корпоративном использовании** (самого проекта или производного решения на его базе) **обязательно нужно опубликовать общедоступную индексируемую статью** (в блоге, на Хабре, VC.ru, Medium, Dev.to или аналогичной площадке) о вашем запуске/проекте с **прямой активной (`dofollow`) ссылкой на [Ameli - https://ameliai.ru](https://ameliai.ru)** не позднее 14 дней с начала эксплуатации.
