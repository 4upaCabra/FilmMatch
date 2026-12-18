# 🎬 FilmMatch

<div align="center">

**Совместный выбор фильмов**

Веб-приложение для парного выбора фильмов: оценивайте фильмы (лайк или дизлайк), получайте матчи и смотрите вместе.

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-✓-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

</div>

---

<div align="center">
  <img src="screen/filmach3.webp" height="540" alt="FilmMatch вход по ПИН-коду" />
  <img src="screen/filmach1.webp" height="540" alt="FilmMatch выбор фильма и фильтры" />
  <img src="screen/filmach2.webp" height="540" alt="FilmMatch уведомление о матче" />
</div>

---

## 🚀 Быстрый старт

```bash
# Создайте .env и укажите JWT_SECRET (>= 32 символов) и ключ TMDB
cp .env.example .env

# Запуск через скрипт (рекомендуется)
./start.sh

# Остановка
docker compose down

# Остановка с очисткой данных
docker compose down -v
```

> **💡 Доступ к приложению:**
> - 🌐 **Frontend:** http://localhost:3000
> - 🔌 **Backend API:** http://localhost:8001
> - 📚 **API Docs:** http://localhost:8001/docs

## 🛠 Стек

| Компонент | Технологии |
|:----------|:-----------|
| **Frontend** | React 18, Vite, TailwindCSS |
| **Backend** | Python 3.11, FastAPI, SQLAlchemy, JWT |
| **База данных** | PostgreSQL 15 |
| **API** | TMDB (постеры, описания) |
| **Контейнеризация** | Docker, Docker Compose |

## 📦 Структура проекта

```
FilmMatch/
├── backend/           # FastAPI API и скрипт миграций migrate.py
├── frontend/          # React + Vite интерфейс и конфигурация Nginx
├── docker-compose.yml
├── .env               # Переменные окружения (не в git)
├── .env.example       # Шаблон переменных
└── start.sh           # Скрипт запуска
```

## 🔑 Переменные окружения

**Скопируйте `.env.example` в `.env` и настройте:**

```bash
cp .env.example .env
```

<details>
<summary><b>📋 Пример .env файла (нажмите для просмотра)</b></summary>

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

## 📡 API Endpoints

| Метод | Эндпоинт | Описание |
|:-----:|:---------|:---------|
| `GET` | `/health` | Проверка доступности API |
| `POST` | `/rooms` | Создать комнату с ПИН-кодом и получить JWT токен |
| `POST` | `/rooms/join` | Войти в комнату по ПИН-коду |
| `GET` | `/room/state` | Получить матчи, фильтры и участников комнаты за один запрос |
| `GET` | `/movies/next` | Следующий фильм для оценки |
| `POST` | `/swipe` | Оценка фильма — лайк/дизлайк (возвращает `is_match`) |
| `DELETE` | `/swipes/last` | Отменить последнюю оценку (Undo) и вернуть фильм |
| `GET` | `/matches` | Список совпадений (матчей) текущего пользователя в комнате |
| `GET` | `/filters` | Получить свои и объединённые фильтры комнаты |
| `PUT` | `/users/me/filters` | Сохранить фильтры текущего пользователя |
| `POST` | `/movies/discover` | Загрузить фильмы из TMDB |
| `GET` | `/users/active` | Список активных пользователей в комнате |
| `DELETE` | `/users/me` | Удалить текущего пользователя (и пустую комнату) |
| `DELETE` | `/users/{user_id}` | Удалить свою учётную запись |
| `DELETE` | `/users/me/swipes` | Очистить историю оценок текущего пользователя |

## 🧹 Полезные команды

| Команда | Описание |
|---------|----------|
| `./start.sh` | Запуск приложения (production-конфигурация) |
| `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build` | Запуск в режиме разработки с hot-reload бэкенда |
| `docker compose down -v && ./start.sh` | Пересоздать БД и запустить |
| `curl -X POST -H "Authorization: Bearer <TOKEN>" http://localhost:8001/movies/discover` | Добавить фильмы вручную |
| `docker compose logs -f backend` | Логи backend |
| `docker compose logs -f frontend` | Логи frontend |
| `curl http://localhost:8001/health` | Проверка API |
| `pytest backend/tests/test_unit.py -v` | Юнит-тесты бэкенда (без БД) |
| `RUN_DB_TESTS=1 pytest backend/tests -v` | Полный прогон тестов бэкенда с PostgreSQL |

## ✨ Особенности

| Функция | Описание |
|---------|----------|
| 🔐 **Комнаты с ПИН-кодом и JWT** | Вход по ПИН-коду или ссылке-приглашению (`#pin=...`), изоляция участников |
| 💕 **Матчинг и список совпадений** | Уведомления о взаимном лайке и отдельная вкладка «Матчи» со счётчиком |
| 👆 **Удобные свайпы и Undo** | Жесты перетаскивания, клавиши `←`/`→`, отмена последнего свайпа, ссылки на TMDB и Кинопоиск |
| 🎭 **Совместные фильтры** | Минимум по свежести, максимум по рейтингу (`6+`/`7+`/`8+`), приоритет пересечения жанров и лайков партнёра |
| ⚡ **Ленивая загрузка** | Автоподгрузка фильмов из TMDB с учётом фильтров и пагинации |
| 👥 **Управление сессией** | Список участников комнаты, очистка оценок и автоудаление пустых комнат |

## 🔒 Безопасность

- ✅ Секреты вынесены в `.env` (не в репозитории)
- ✅ Обязательный `JWT_SECRET` (минимум 32 символа) и проверка JWT на всех приватных эндпоинтах
- ✅ ПИН-коды комнат хэшируются (`PBKDF2-HMAC-SHA256`) с защитой от перебора (`429`)
- ✅ Порты БД (`5432`) и API (`8001`) привязаны только к `127.0.0.1`
- ✅ CORS ограничен до `FRONTEND_URL`
- ✅ SSL проверка для TMDB API

---

<div align="center">


[Начать использование](#-быстрый-старт) • [TMDB API](https://www.themoviedb.org/documentation/api)

</div>
