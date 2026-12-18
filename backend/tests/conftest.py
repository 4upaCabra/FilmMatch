import os
import sys
from pathlib import Path

import pytest
from sqlalchemy import text

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault(
    "JWT_SECRET",
    "test-jwt-secret-key-with-at-least-32-chars-0123456789",
)
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://user:change_me_db_password@localhost:5432/movie_matcher",
)


@pytest.fixture(scope="session")
def db_engine():
    from app.database import engine
    from migrate import run_migrations

    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        run_migrations()
    except Exception as exc:
        if os.getenv("RUN_DB_TESTS") == "1":
            raise
        pytest.skip(f"PostgreSQL unavailable for integration tests: {exc}")

    return engine


@pytest.fixture()
def db_session(db_engine):
    from app import models
    from app.database import SessionLocal

    session = SessionLocal()
    try:
        session.query(models.Swipe).delete()
        session.query(models.User).delete()
        session.query(models.Room).delete()
        session.query(models.Movie).delete()
        session.query(models.DiscoverState).delete()
        session.commit()
        yield session
    finally:
        session.rollback()
        session.query(models.Swipe).delete()
        session.query(models.User).delete()
        session.query(models.Room).delete()
        session.query(models.Movie).delete()
        session.query(models.DiscoverState).delete()
        session.commit()
        session.close()
