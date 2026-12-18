from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import List, Optional
import os

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from . import auth, crud, models, rate_limit, schemas, tmdb
from .database import get_db


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await tmdb.init_client()
    try:
        yield
    finally:
        await crud.shutdown_background_tasks()
        await tmdb.close_client()


app = FastAPI(title="FilmMatch API", lifespan=lifespan)

raw_origins = os.getenv("FRONTEND_URL", "http://localhost:3000,http://localhost:5173")
allowed_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
allow_all_origins = "*" in allowed_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_all_origins else allowed_origins,
    allow_credentials=not allow_all_origins,
    allow_methods=["GET", "POST", "DELETE", "PUT", "PATCH", "OPTIONS"],
    allow_headers=["*"],
)

pin_attempt_limiter = rate_limit.SlidingWindowLimiter(max_attempts=10, window_seconds=300.0)
room_create_limiter = rate_limit.SlidingWindowLimiter(max_attempts=10, window_seconds=300.0)
discover_limiter = rate_limit.SlidingWindowLimiter(max_attempts=5, window_seconds=60.0)


def _issue_room_token(user: models.User, room: models.Room) -> auth.Token:
    access_token_expires = timedelta(minutes=auth.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = auth.create_access_token(
        data={
            "sub": user.username,
            "user_id": user.id,
            "room_id": room.id,
            "room_code": room.code,
        },
        expires_delta=access_token_expires,
    )
    return auth.Token(
        access_token=access_token,
        user_id=user.id,
        username=user.username,
        room_id=room.id,
        room_code=room.code,
    )


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.post("/rooms", response_model=auth.Token)
def create_room(
    request: Request,
    payload: schemas.RoomCreateRequest,
    db: Session = Depends(get_db),
):
    """Создать новую комнату с ПИН-кодом и войти в неё."""
    client_ip = rate_limit.get_client_ip(request)
    if pin_attempt_limiter.is_limited(client_ip):
        raise HTTPException(
            status_code=429,
            detail="Слишком много попыток проверки ПИН-кода. Подождите 5 минут.",
        )
    if room_create_limiter.is_limited(client_ip):
        raise HTTPException(
            status_code=429,
            detail="Слишком много попыток создания комнаты. Подождите 5 минут.",
        )

    pin_lookup = auth.compute_pin_lookup(payload.pin)
    room = crud.create_room(
        db,
        pin_hash=auth.hash_pin(payload.pin),
        pin_lookup=pin_lookup,
    )
    if room is None:
        pin_attempt_limiter.record(client_ip)
        raise HTTPException(
            status_code=409,
            detail="Комната с таким ПИН-кодом уже существует. Войдите в неё.",
        )
    room_create_limiter.record(client_ip)
    pin_attempt_limiter.reset(client_ip)
    db_user = crud.get_or_create_user(db, room_id=room.id, username=payload.username)
    return _issue_room_token(db_user, room)


@app.post("/rooms/join", response_model=auth.Token)
def join_room(
    request: Request,
    payload: schemas.RoomJoinRequest,
    db: Session = Depends(get_db),
):
    """Войти в существующую комнату по ПИН-коду."""
    client_ip = rate_limit.get_client_ip(request)
    if pin_attempt_limiter.is_limited(client_ip):
        raise HTTPException(
            status_code=429,
            detail="Слишком много неверных попыток ПИН-кода. Подождите 5 минут.",
        )

    pin_lookup = auth.compute_pin_lookup(payload.pin)
    room = crud.get_room_by_pin_lookup(db, pin_lookup)
    if not room or not auth.verify_pin(payload.pin, room.pin_hash):
        pin_attempt_limiter.record(client_ip)
        raise HTTPException(status_code=404, detail="Комната с таким ПИН-кодом не найдена")

    pin_attempt_limiter.reset(client_ip)
    db_user = crud.get_or_create_user(db, room_id=room.id, username=payload.username)
    return _issue_room_token(db_user, room)


async def get_current_user(
    token: str = Depends(auth.oauth2_scheme),
    db: Session = Depends(get_db),
) -> models.User:
    """Получить текущего пользователя из JWT токена."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    token_data = auth.decode_access_token(token)
    if token_data is None:
        raise credentials_exception
    user = (
        db.query(models.User)
        .filter(
            models.User.id == token_data.user_id,
            models.User.room_id == token_data.room_id,
        )
        .first()
    )
    if user is None:
        raise credentials_exception
    return user


@app.get("/movies/next", response_model=schemas.MovieResponse)
async def get_next_movie(
    max_age: Optional[int] = Query(default=None, ge=0, le=150),
    genre: Optional[List[str]] = Query(default=None),
    min_rating: Optional[float] = Query(default=None, ge=0.0, le=10.0),
    country: Optional[List[str]] = Query(default=None),
    exclude_country: Optional[List[str]] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    filters_state = crud.get_effective_filters(db, current_user.id, current_user.room_id)
    if max_age is None:
        target_max_age = filters_state["effective"]["max_age"]
    elif (
        db.query(models.User.id)
        .filter(
            models.User.room_id == current_user.room_id,
            models.User.filter_max_age.is_not(None),
        )
        .first()
        is not None
    ):
        target_max_age = min(filters_state["effective"]["max_age"], max_age)
    else:
        target_max_age = max_age

    eff_min_rating = filters_state["effective"].get("min_rating")
    if eff_min_rating is not None and min_rating is not None:
        target_min_rating = max(eff_min_rating, min_rating)
    else:
        target_min_rating = eff_min_rating if eff_min_rating is not None else min_rating

    target_genres = filters_state["effective"]["genres"] or genre
    target_countries = filters_state["effective"].get("countries") or country
    target_excluded_countries = sorted(
        set(filters_state["effective"].get("excluded_countries") or [])
        | set(crud._normalize_countries(exclude_country))
    )
    min_year = datetime.now(timezone.utc).year - target_max_age
    genre_groups = crud.get_active_genre_groups(db, current_user.room_id)
    country_groups = crud.get_active_country_groups(db, current_user.room_id)

    movie = await crud.get_next_movie(
        db,
        user_id=current_user.id,
        room_id=current_user.room_id,
        min_year=min_year,
        genre=target_genres,
        genre_groups=genre_groups,
        my_genres=filters_state["my"]["genres"],
        min_rating=target_min_rating,
        countries=target_countries,
        country_groups=country_groups,
        excluded_countries=target_excluded_countries,
    )
    if not movie:
        raise HTTPException(status_code=404, detail="No movies left to swipe!")
    return movie


@app.post("/movies/discover")
async def discover_movies(
    page: Optional[int] = Query(default=None, ge=1, le=500),
    pages: int = Query(default=1, ge=1, le=10),
    max_age: Optional[int] = Query(default=None, ge=0, le=150),
    genre: Optional[List[str]] = Query(default=None),
    min_rating: Optional[float] = Query(default=None, ge=0.0, le=10.0),
    country: Optional[List[str]] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Загрузить новые фильмы из TMDB (одну страницу или пачку страниц за один вызов)."""
    rate_key = str(current_user.id)
    if discover_limiter.is_limited(rate_key):
        raise HTTPException(status_code=429, detail="Too many discover requests. Max 5 per minute.")
    discover_limiter.record(rate_key)

    target_max_age = max_age
    target_genres = genre
    target_min_rating = min_rating
    target_countries = country
    if (
        target_max_age is None
        and target_genres is None
        and target_min_rating is None
        and target_countries is None
    ):
        filters_state = crud.get_effective_filters(db, current_user.id, current_user.room_id)
        target_max_age = filters_state["effective"]["max_age"]
        target_genres = filters_state["effective"]["genres"] or None
        target_min_rating = filters_state["effective"].get("min_rating")
        target_countries = filters_state["effective"].get("countries") or None

    min_year = None
    if target_max_age is not None:
        min_year = datetime.now(timezone.utc).year - target_max_age

    result = await crud.discover_next_pages(
        db,
        pages=pages,
        page=page,
        min_year=min_year,
        genres=target_genres,
        min_rating=target_min_rating,
        countries=target_countries,
    )
    return {
        "message": f"Added {result['added']} new movies",
        **result,
    }


@app.get("/users/active", response_model=List[schemas.UserResponse])
def get_active_users(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return crud.get_active_users(db, current_user.room_id)


@app.delete("/users/me")
def delete_my_account(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Удалить текущего пользователя и все его данные (завершить сессию)."""
    crud.delete_user(db, current_user.id)
    return {"message": "User deleted"}


@app.delete("/users/me/swipes")
def clear_my_swipes(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Очистить оценки текущего пользователя."""
    crud.clear_user_swipes(db, current_user.id)
    return {"message": "Swipe history cleared"}


@app.delete("/users/{user_id}")
def delete_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Удалить пользователя и все его данные (только свою учётную запись)."""
    if user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You can only delete your own account")
    crud.delete_user(db, user_id)
    return {"message": "User deleted"}


@app.post("/swipe", response_model=schemas.SwipeResponse)
def create_swipe(
    swipe: schemas.SwipeCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Создать оценку фильма от имени текущего пользователя."""
    swipe_data = {
        "user_id": current_user.id,
        "movie_id": swipe.movie_id,
        "is_liked": swipe.is_liked,
    }
    result = crud.create_swipe(db, swipe_data=swipe_data, room_id=current_user.room_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Movie not found")
    return result


@app.delete("/swipes/last", response_model=schemas.UndoSwipeResponse)
def undo_last_swipe(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Отменить последний свайп текущего пользователя и вернуть фильм."""
    result = crud.undo_last_swipe(db, current_user.id)
    if result is None:
        raise HTTPException(status_code=404, detail="Нет оценок для отмены")
    return result


@app.get("/matches", response_model=List[schemas.MatchResponse])
def get_my_matches(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Получить все фильмы с взаимными лайками текущего пользователя в его комнате."""
    return crud.get_user_matches(db, current_user.id, current_user.room_id)


@app.get("/room/state", response_model=schemas.RoomStateResponse)
def get_room_state(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Получить актуальное состояние комнаты: матчи, фильтры и активных участников."""
    return {
        "matches": crud.get_user_matches(db, current_user.id, current_user.room_id),
        "filters": crud.get_effective_filters(db, current_user.id, current_user.room_id),
        "users": crud.get_active_users(db, current_user.room_id),
    }


@app.get("/filters", response_model=schemas.FiltersStateResponse)
def get_filters(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Получить свои и объединённые эффективные фильтры участников комнаты."""
    return crud.get_effective_filters(db, current_user.id, current_user.room_id)


@app.put("/users/me/filters", response_model=schemas.FiltersStateResponse)
def update_my_filters(
    filters: schemas.UserFiltersUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Сохранить фильтры текущего пользователя и вернуть объединённое состояние комнаты."""
    return crud.update_user_filters(
        db,
        current_user.id,
        current_user.room_id,
        max_age=filters.max_age,
        genres=filters.genres,
        min_rating=filters.min_rating,
        countries=filters.countries,
        countries_mode=filters.countries_mode,
    )
