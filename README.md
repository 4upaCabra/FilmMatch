# 🎬 FilmMatch

<div align="center">

**Совместный выбор фильмов**

Веб-приложение для парного выбора фильмов: оценивайте фильмы свайпами или клавишами, настраивайте общие фильтры, смотрите список совпадений и выбирайте кино вместе.

[![CI](https://github.com/4upaCabra/FilmMatch/actions/workflows/ci.yml/badge.svg)](https://github.com/4upaCabra/FilmMatch/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-✓-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

</div>

---

<div align="center">
  <img src="screen/desktop-swipe.webp" width="780" alt="FilmMatch — десктопная версия: карточка фильма и панель фильтров" />
</div>

<br />

<div align="center">
  <img src="screen/mobile-swipe.webp" height="500" alt="FilmMatch — мобильная версия: карточка фильма и активные фильтры" />
  <img src="screen/mobile-filters.webp" height="500" alt="FilmMatch — мобильная версия: шторка фильтров комнаты" />
  <img src="screen/mobile-match.webp" height="500" alt="FilmMatch — мобильная версия: уведомление о матче" />
</div>

---

## 🚀 Быстрый старт

```bash
# Создайте .env и укажите JWT_SECRET (>= 32 символов) и ключ TMDB
cp .env.example .env

# Запуск в production-режиме (рекомендуется)
./start.sh

# Запуск для разработки с hot-reload бэкенда
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

# Остановка
docker compose down

# Остановка с очисткой данных
docker compose down -v
```

> **Доступ к приложению:**
> - **Frontend:** http://localhost:3000
> - **Backend API:** http://localhost:8001
> - **API Docs:** http://localhost:8001/docs

## Стек

| Компонент | Технологии |
|:----------|:-----------|
| **Frontend** | React 18, Vite, TailwindCSS, Lucide Icons, ESLint |
| **Backend** | Python 3.11, FastAPI, SQLAlchemy, PyJWT, pytest |
| **База данных** | PostgreSQL 15 |
| **API** | TMDB (постеры, описания, рейтинги, жанры, страны) |
| **Инфраструктура** | Docker, Docker Compose (prod/dev), Nginx (gzip, кэш ассетов), GitHub Actions CI |

## Структура проекта

```
FilmMatch/
├── .github/workflows/
│   └── ci.yml                 # Автоматические проверки backend (pytest) и frontend (lint + build)
├── backend/
│   ├── app/
│   │   ├── auth.py            # JWT и хэширование ПИН-кодов (PBKDF2-HMAC-SHA256)
│   │   ├── crud.py            # Бизнес-логика: комнаты, подбор, фильтры, матчи, Undo
│   │   ├── database.py        # Подключение к PostgreSQL
│   │   ├── main.py            # FastAPI эндпоинты и lifespan
│   │   ├── models.py          # SQLAlchemy модели (Room, User, Movie, Swipe, DiscoverState)
│   │   ├── rate_limit.py      # Скользящее окно rate-limit и проверка прокси X-Real-IP
│   │   ├── schemas.py         # Pydantic схемы запросов и ответов
│   │   └── tmdb.py            # Асинхронный клиент TMDB API
│   ├── tests/
│   │   ├── conftest.py        # Фикстуры pytest и PostgreSQL
│   │   ├── test_unit.py       # Юнит-тесты (без БД)
│   │   └── test_api.py        # Интеграционные тесты API с PostgreSQL
│   ├── Dockerfile             # Production-образ (непривилегированный appuser)
│   ├── migrate.py             # Идемпотентные миграции схемы БД
│   ├── requirements.txt
│   └── requirements-dev.txt
├── frontend/
│   ├── src/
│   │   ├── api/client.js      # Axios-клиент с JWT и обработкой 401
│   │   ├── components/
│   │   │   ├── LoginScreen.jsx    # Создание/вход по ПИН-коду и автоподхват #pin=...
│   │   │   ├── SwipeScreen.jsx    # Вкладки «Подбор» / «Матчи», синхронизация /room/state, клавиатура
│   │   │   ├── MovieCard.jsx      # Карточка с drag-свайпами, Undo, описанием и ссылками TMDB/КП
│   │   │   ├── MatchesView.jsx    # Список всех совпадений комнаты
│   │   │   ├── FiltersPanel.jsx   # Свежесть, минимальный рейтинг, страны и совместные жанры
│   │   │   └── CountryMultiSelect.jsx # Выпадающий список стран с поиском и мультивыбором
│   │   └── App.jsx
│   ├── .eslintrc.cjs          # Конфигурация ESLint
│   ├── Dockerfile             # Multi-stage сборка (Node 22 + Nginx Alpine)
│   └── nginx.conf             # Прокси /api/, gzip, кэширование ассетов и security-заголовки
├── docker-compose.yml         # Production-конфигурация (healthchecks, без --reload)
├── docker-compose.dev.yml     # Override для разработки (bind-mount и --reload)
├── .env.example               # Шаблон переменных окружения
└── start.sh                   # Скрипт запуска
```

## Переменные окружения

**Скопируйте `.env.example` в `.env` и настройте:**

```bash
cp .env.example .env
```

<details>
<summary><b>Пример .env файла (нажмите для просмотра)</b></summary>

```env
# Database
POSTGRES_USER=user
POSTGRES_PASSWORD=SecurePass2024
POSTGRES_DB=movie_matcher
DATABASE_URL=postgresql://user:SecurePass2024@db:5432/movie_matcher

# TMDB API (получите на https://www.themoviedb.org/settings/api)
TMDB_API_KEY=your_api_key_here
TMDB_BEARER_TOKEN=your_bearer_token_here
# Оставьте пустым или укажите прокси для TMDB
TMDB_PROXY_URL=

# JWT Secret (обязательно >= 32 символов, например: openssl rand -hex 32)
JWT_SECRET=replace-with-random-64-char-hex-secret-from-openssl-rand-hex-32

# Frontend URL (для CORS)
FRONTEND_URL=http://localhost:3000
```

</details>

## API Endpoints

| Метод | Эндпоинт | Описание |
|:-----:|:---------|:---------|
| `GET` | `/health` | Проверка доступности API |
| `POST` | `/rooms` | Создать комнату с ПИН-кодом и получить JWT токен |
| `POST` | `/rooms/join` | Войти в комнату по ПИН-коду (или восстановить сессию по имени) |
| `GET` | `/room/state` | Получить матчи, фильтры и активных участников комнаты за один запрос |
| `GET` | `/movies/next` | Следующий фильм с учётом фильтров комнаты (`max_age`, `genre`, `min_rating`, `country`, `exclude_country`) |
| `POST` | `/swipe` | Оценка фильма — лайк/дизлайк (возвращает `is_match`) |
| `DELETE` | `/swipes/last` | Отменить последнюю оценку (Undo) и вернуть фильм |
| `GET` | `/matches` | Список совпадений (матчей) текущего пользователя в комнате |
| `GET` | `/filters` | Получить свои и объединённые фильтры комнаты |
| `PUT` | `/users/me/filters` | Сохранить фильтры пользователя (`max_age` по умолчанию 5 лет, `genres`, `min_rating`, `countries`, `countries_mode`) |
| `POST` | `/movies/discover` | Дозагрузить фильмы из TMDB с учётом `max_age`, `genre`, `min_rating` и `country` |
| `GET` | `/users/active` | Список активных пользователей в комнате |
| `DELETE` | `/users/me` | Удалить текущего пользователя (и пустую комнату) |
| `DELETE` | `/users/{user_id}` | Удалить свою учётную запись |
| `DELETE` | `/users/me/swipes` | Очистить историю оценок текущего пользователя |

## Тестирование и CI

В репозитории настроен **GitHub Actions CI** ([ci.yml](.github/workflows/ci.yml)), который автоматически проверяет каждый push и pull request в `main`:
- **Backend**: миграция схемы на `postgres:15-alpine` и полный прогон `pytest`.
- **Frontend**: `npm run lint` (`--max-warnings 0`) и production-сборка `npm run build`.

Локальные команды:

```bash
# Юнит-тесты бэкенда (без БД)
pytest backend/tests/test_unit.py -v

# Полный прогон тестов бэкенда с PostgreSQL
RUN_DB_TESTS=1 pytest backend/tests -v

# Линтер и сборка фронтенда
cd frontend && npm run lint && npm run build
```

## Полезные команды

| Команда | Описание |
|---------|----------|
| `./start.sh` | Запуск приложения (production-конфигурация) |
| `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build` | Запуск в режиме разработки с hot-reload бэкенда |
| `docker compose down -v && ./start.sh` | Пересоздать БД и запустить |
| `curl -X POST -H "Authorization: Bearer <TOKEN>" http://localhost:8001/movies/discover` | Добавить фильмы вручную |
| `docker compose logs -f backend` | Логи backend |
| `docker compose logs -f frontend` | Логи frontend |
| `curl http://localhost:8001/health` | Проверка API |

## Особенности

| Функция | Описание |
|---------|----------|
| **Адаптивный интерфейс** | Одноэкранная мобильная версия со шторкой фильтров и двухколоночная раскладка для десктопа |
| **Комнаты с ПИН-кодом и приглашениями** | Вход по ПИН-коду, ссылка-приглашение (`#pin=...`), повторный вход под тем же именем для восстановления сессии |
| **Матчи и вкладка «Матчи»** | Вкладка «Матчи» со счётчиком и полным списком совпадений + мгновенный попап при взаимном лайке со ссылкой на Кинопоиск |
| **Свайпы, клавиатура и Undo** | Жесты перетаскивания с блокировкой оси скролла, клавиши `←`/`→`, кнопка Undo (отмена последнего свайпа), страна производства, раскрытие полного описания и ссылки на TMDB / Кинопоиск |
| **Совместные фильтры** | Свежесть по минимуму (дефолт 5 лет), минимальный рейтинг по максимуму (`Любой / 6+ / 7+ / 8+`), мультивыбор стран с поиском и режимом «Включить / Исключить», приоритет пересечения жанров/стран и лайков партнёра, кнопка сброса фильтров |
| **Единая синхронизация комнаты** | Обновление матчей, фильтров и списка активных участников одним запросом `GET /room/state` |
| **Ленивая загрузка из TMDB** | Автоподгрузка фильмов в фоне с учётом текущих фильтров, рейтинга, стран и комбинаций жанров |
| **Управление сессией** | Меню профиля в шапке, полоса участников комнаты, очистка своих оценок, выход и автоудаление пустых комнат |

## 🔒 Безопасность

- Секреты вынесены в `.env` (не в репозитории), обязательный `JWT_SECRET` (минимум 32 символа) и проверка JWT на всех приватных эндпоинтах
- ПИН-коды комнат хэшируются (`PBKDF2-HMAC-SHA256`), а rate-limit (`429`) защищает оба эндпоинта `POST /rooms` и `POST /rooms/join` от перебора и проверки занятости ПИН-кода; отдельный лимит установлен на `POST /movies/discover`
- Заголовок `X-Real-IP` принимается только от приватных/loopback прокси (защита от спуфинга IP)
- ПИН-код в ссылке-приглашении передаётся через URL-фрагмент (`#pin=...`, не попадает в серверные логи) и хранится в браузере только в `sessionStorage`
- Backend-контейнер запускается от непривилегированного пользователя (`appuser`)
- Порты БД (`5432`) и API (`8001`) привязаны только к `127.0.0.1`, CORS ограничен до `FRONTEND_URL`
- В Nginx настроены security-заголовки (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), gzip и кэширование статики

---

<div align="center">

[Начать использование](#-быстрый-старт) • [TMDB API](https://www.themoviedb.org/documentation/api)

</div>
