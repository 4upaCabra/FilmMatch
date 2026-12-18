#!/usr/bin/env python3
"""Скрипт миграции БД — создание таблиц и идемпотентное обновление схемы."""
import secrets

from dotenv import load_dotenv
from sqlalchemy import text

load_dotenv()

from app.auth import hash_pin
from app.database import Base, engine
from app import models  # noqa: F401


def run_migrations() -> None:
    print("Running database migrations...")
    Base.metadata.create_all(bind=engine)

    with engine.begin() as conn:
        # Идемпотентное обновление существующих томов PostgreSQL
        conn.execute(text("ALTER TABLE movies ADD COLUMN IF NOT EXISTS description TEXT;"))
        conn.execute(text("ALTER TABLE movies ADD COLUMN IF NOT EXISTS tmdb_id INTEGER;"))
        conn.execute(text("ALTER TABLE movies ADD COLUMN IF NOT EXISTS countries VARCHAR[];"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS filter_max_age INTEGER;"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS filter_genres VARCHAR[];"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS filter_min_rating DOUBLE PRECISION;"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS filter_countries VARCHAR[];"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS filter_countries_mode VARCHAR(16);"))
        conn.execute(
            text(
                """
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'swipes'
                          AND column_name = 'created_at'
                          AND data_type = 'timestamp without time zone'
                    ) THEN
                        ALTER TABLE swipes
                            ALTER COLUMN created_at TYPE TIMESTAMPTZ
                            USING created_at AT TIME ZONE 'UTC';
                    END IF;
                END $$;
                """
            )
        )
        conn.execute(
            text(
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS room_id INTEGER "
                "REFERENCES rooms(id) ON DELETE CASCADE;"
            )
        )

        null_room_count = conn.execute(
            text("SELECT COUNT(*) FROM users WHERE room_id IS NULL;")
        ).scalar_one()
        if null_room_count > 0:
            legacy_hash = hash_pin(secrets.token_hex(8))
            conn.execute(
                text(
                    "INSERT INTO rooms (code, pin_hash) VALUES ('LEGACY', :pin_hash) "
                    "ON CONFLICT (code) DO NOTHING;"
                ),
                {"pin_hash": legacy_hash},
            )
            legacy_room_id = conn.execute(
                text("SELECT id FROM rooms WHERE code = 'LEGACY';")
            ).scalar_one()
            conn.execute(
                text("UPDATE users SET room_id = :rid WHERE room_id IS NULL;"),
                {"rid": legacy_room_id},
            )

        conn.execute(text("ALTER TABLE users ALTER COLUMN room_id SET NOT NULL;"))
        conn.execute(text("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;"))
        conn.execute(text("DROP INDEX IF EXISTS ix_users_username;"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_users_room_id ON users (room_id);"))
        conn.execute(
            text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_room_username ON users (room_id, username);")
        )
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS pin_lookup VARCHAR(64);"))
        conn.execute(
            text("CREATE UNIQUE INDEX IF NOT EXISTS ix_rooms_pin_lookup ON rooms (pin_lookup) WHERE pin_lookup IS NOT NULL;")
        )
        conn.execute(
            text("CREATE UNIQUE INDEX IF NOT EXISTS ix_movies_tmdb_id ON movies (tmdb_id) WHERE tmdb_id IS NOT NULL;")
        )

        # Очистка устаревшей таблицы истории Кинопоиска и технического default_user без активности
        conn.execute(text("DROP TABLE IF EXISTS watch_history;"))
        conn.execute(
            text(
                "DELETE FROM users WHERE username = 'default_user' "
                "AND NOT EXISTS (SELECT 1 FROM swipes WHERE swipes.user_id = users.id);"
            )
        )

        # Удаление возможных старых дублей свайпов перед созданием уникального индекса
        conn.execute(
            text(
                "DELETE FROM swipes a USING swipes b "
                "WHERE a.id < b.id AND a.user_id = b.user_id AND a.movie_id = b.movie_id;"
            )
        )
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_swipes_user_id ON swipes (user_id);"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_swipes_movie_id ON swipes (movie_id);"))
        conn.execute(
            text("CREATE UNIQUE INDEX IF NOT EXISTS ix_swipes_user_movie ON swipes (user_id, movie_id);")
        )

    print("Database schema is up to date!")


if __name__ == "__main__":
    run_migrations()
