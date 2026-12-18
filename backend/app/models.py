from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Float, Boolean, ForeignKey, DateTime, ARRAY, UniqueConstraint
from sqlalchemy.orm import relationship
from .database import Base


def _utcnow():
    return datetime.now(timezone.utc)


class Room(Base):
    __tablename__ = "rooms"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(10), unique=True, nullable=False, index=True)
    pin_hash = Column(String, nullable=False)
    pin_lookup = Column(String(64), unique=True, nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), default=_utcnow)

    users = relationship("User", back_populates="room", cascade="all, delete-orphan")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("room_id", "username", name="_room_username_uc"),
    )

    id = Column(Integer, primary_key=True, index=True)
    room_id = Column(Integer, ForeignKey("rooms.id", ondelete="CASCADE"), nullable=False, index=True)
    username = Column(String, nullable=False)
    filter_max_age = Column(Integer, nullable=True)
    filter_genres = Column(ARRAY(String), nullable=True)
    filter_min_rating = Column(Float, nullable=True)
    filter_countries = Column(ARRAY(String), nullable=True)
    filter_countries_mode = Column(String(16), nullable=True)

    room = relationship("Room", back_populates="users")
    swipes = relationship("Swipe", back_populates="user", cascade="all, delete-orphan")


class Movie(Base):
    __tablename__ = "movies"

    id = Column(Integer, primary_key=True, index=True)
    tmdb_id = Column(Integer, unique=True, nullable=True, index=True)
    title = Column(String, nullable=False)
    year = Column(Integer, nullable=True)
    genres = Column(ARRAY(String), nullable=True)
    countries = Column(ARRAY(String), nullable=True)
    tags = Column(ARRAY(String), nullable=True)
    rating = Column(Float, nullable=True)
    poster_url = Column(String, nullable=True)
    description = Column(String, nullable=True)

    swipes = relationship("Swipe", back_populates="movie", cascade="all, delete-orphan")


class Swipe(Base):
    __tablename__ = "swipes"
    __table_args__ = (
        UniqueConstraint("user_id", "movie_id", name="_user_movie_swipe_uc"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    movie_id = Column(Integer, ForeignKey("movies.id", ondelete="CASCADE"), nullable=False, index=True)
    is_liked = Column(Boolean, nullable=False)
    created_at = Column(DateTime(timezone=True), default=_utcnow)

    user = relationship("User", back_populates="swipes")
    movie = relationship("Movie", back_populates="swipes")


class DiscoverState(Base):
    __tablename__ = "discover_state"

    key = Column(String, primary_key=True)
    next_page = Column(Integer, nullable=False, default=1)
    updated_at = Column(DateTime(timezone=True), default=_utcnow, onupdate=_utcnow)
