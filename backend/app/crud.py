import asyncio
import itertools
import logging
import secrets
import time
from datetime import datetime, timezone
from typing import List, Optional, Union

from sqlalchemy import and_, case, exists, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models, tmdb

logger = logging.getLogger(__name__)

DEFAULT_MAX_AGE = 5
TMDB_MAX_PAGE = 500
DISCOVER_COOLDOWN_SECONDS = 300.0
DISCOVER_ERROR_COOLDOWN_SECONDS = 60.0

_running_discover_keys: set[str] = set()
_discover_cooldowns: dict[str, float] = {}
_background_tasks: set[asyncio.Task] = set()


async def shutdown_background_tasks() -> None:
    tasks = list(_background_tasks)
    for task in tasks:
        task.cancel()
    if tasks:
        await asyncio.gather(*tasks, return_exceptions=True)


_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _generate_room_code(length: int = 6) -> str:
    return "".join(secrets.choice(_ROOM_CODE_ALPHABET) for _ in range(length))


def get_room_by_pin_lookup(db: Session, pin_lookup: str) -> Optional[models.Room]:
    return db.query(models.Room).filter(models.Room.pin_lookup == pin_lookup).first()


def create_room(db: Session, pin_hash: str, pin_lookup: str) -> Optional[models.Room]:
    if get_room_by_pin_lookup(db, pin_lookup) is not None:
        return None
    for _ in range(10):
        code = _generate_room_code()
        if not get_room_by_code(db, code):
            room = models.Room(code=code, pin_hash=pin_hash, pin_lookup=pin_lookup)
            db.add(room)
            try:
                db.commit()
                db.refresh(room)
                return room
            except IntegrityError:
                db.rollback()
                if get_room_by_pin_lookup(db, pin_lookup) is not None:
                    return None
    raise RuntimeError("Failed to generate unique room code")


def get_room_by_code(db: Session, code: str) -> Optional[models.Room]:
    normalized = code.strip().upper()
    return db.query(models.Room).filter(models.Room.code == normalized).first()


def get_user(db: Session, user_id: int) -> Optional[models.User]:
    return db.query(models.User).filter(models.User.id == user_id).first()


def get_or_create_user(db: Session, room_id: int, username: str) -> models.User:
    stmt = (
        pg_insert(models.User)
        .values(room_id=room_id, username=username)
        .on_conflict_do_nothing(index_elements=["room_id", "username"])
    )
    db.execute(stmt)
    db.commit()
    return (
        db.query(models.User)
        .filter(models.User.room_id == room_id, models.User.username == username)
        .one()
    )


def create_swipe(db: Session, swipe_data: dict, room_id: int) -> Optional[dict]:
    movie = db.query(models.Movie).filter(models.Movie.id == swipe_data["movie_id"]).first()
    if movie is None:
        return None

    now = datetime.now(timezone.utc)
    stmt = (
        pg_insert(models.Swipe)
        .values(
            user_id=swipe_data["user_id"],
            movie_id=swipe_data["movie_id"],
            is_liked=swipe_data["is_liked"],
            created_at=now,
        )
        .on_conflict_do_update(
            index_elements=["user_id", "movie_id"],
            set_={"is_liked": swipe_data["is_liked"], "created_at": now},
        )
        .returning(models.Swipe.id, models.Swipe.created_at)
    )
    row = db.execute(stmt).one()
    db.commit()

    is_match = False
    match_movie = None
    if swipe_data["is_liked"]:
        other_like = (
            db.query(models.Swipe)
            .join(models.User, models.User.id == models.Swipe.user_id)
            .filter(
                models.Swipe.movie_id == swipe_data["movie_id"],
                models.Swipe.user_id != swipe_data["user_id"],
                models.User.room_id == room_id,
                models.Swipe.is_liked.is_(True),
            )
            .first()
        )
        if other_like:
            is_match = True
            match_movie = movie

    return {
        "id": row.id,
        "user_id": swipe_data["user_id"],
        "movie_id": swipe_data["movie_id"],
        "is_liked": swipe_data["is_liked"],
        "created_at": row.created_at,
        "is_match": is_match,
        "movie": match_movie,
    }


def _normalize_genres(genres: Optional[Union[str, List[str]]]) -> list[str]:
    if not genres:
        return []
    raw = [genres] if isinstance(genres, str) else list(genres)
    return [g.strip().lower() for g in raw if g and g.strip()]


def _normalize_countries(countries: Optional[Union[str, List[str]]]) -> list[str]:
    if not countries:
        return []
    raw = [countries] if isinstance(countries, str) else list(countries)
    result: set[str] = set()
    for c in raw:
        if not isinstance(c, str):
            continue
        code = c.strip().upper()
        if len(code) == 2 and code.isalpha() and code.isascii():
            result.add(code)
    return sorted(result)


def _normalize_countries_mode(mode: Optional[str]) -> str:
    if isinstance(mode, str) and mode.strip().lower() == "exclude":
        return "exclude"
    return "include"


def _make_discover_key(
    min_year: Optional[int] = None,
    genres_list: Optional[list[str]] = None,
    genre_mode: str = "or",
    min_rating: Optional[float] = None,
    countries_list: Optional[list[str]] = None,
) -> str:
    normalized = sorted(set(genres_list or []))
    rating_part = f"{min_rating:.1f}" if min_rating is not None and min_rating > 0 else ""
    countries_part = ",".join(sorted(set(countries_list or [])))
    if min_year is None and not normalized and not rating_part and not countries_part:
        return "general"
    prefix = "and" if genre_mode == "and" else "filter"
    base = f"{prefix}:{min_year or ''}:{','.join(normalized)}:{rating_part}"
    if countries_part:
        return f"{base}:{countries_part}"
    return base


def _get_next_discover_page(db: Session, key: str) -> int:
    state = db.query(models.DiscoverState).filter(models.DiscoverState.key == key).first()
    return state.next_page if state else 1


def _set_next_discover_page(db: Session, key: str, next_page: int) -> None:
    now = datetime.now(timezone.utc)
    stmt = (
        pg_insert(models.DiscoverState)
        .values(key=key, next_page=next_page, updated_at=now)
        .on_conflict_do_update(
            index_elements=[models.DiscoverState.key],
            set_={"next_page": next_page, "updated_at": now},
        )
    )
    db.execute(stmt)
    db.commit()


def _save_movies_to_db(
    db: Session,
    all_results: list[dict],
    genre_map: dict[int, str],
) -> int:
    if not all_results:
        return 0

    unique_items: list[dict] = []
    items_by_tmdb_id: dict[int, dict] = {}
    items_by_title: dict[tuple[str, Optional[int]], dict] = {}

    for item in all_results:
        title = (item.get("title") or "").strip()
        if not title:
            continue

        release_date = item.get("release_date") or ""
        year: Optional[int] = None
        if len(release_date) >= 4 and release_date[:4].isdigit():
            year = int(release_date[:4])

        item_countries = set(_normalize_countries(item.get("origin_country") or [])) | set(
            _normalize_countries(item.get("_inferred_countries") or [])
        )

        tmdb_id = item.get("id")
        if tmdb_id is not None:
            existing_item = items_by_tmdb_id.get(tmdb_id)
            if existing_item is not None:
                existing_item["_parsed_countries"].update(item_countries)
                continue
        else:
            key = (title, year)
            existing_item = items_by_title.get(key)
            if existing_item is not None:
                existing_item["_parsed_countries"].update(item_countries)
                continue

        item_copy = dict(item)
        item_copy["_parsed_title"] = title
        item_copy["_parsed_year"] = year
        item_copy["_parsed_countries"] = item_countries
        unique_items.append(item_copy)
        if tmdb_id is not None:
            items_by_tmdb_id[tmdb_id] = item_copy
        else:
            items_by_title[(title, year)] = item_copy

    if not unique_items:
        return 0

    seen_tmdb_ids = set(items_by_tmdb_id.keys())
    existing_by_tmdb_id: dict[int, models.Movie] = {}
    if seen_tmdb_ids:
        for m in db.query(models.Movie).filter(models.Movie.tmdb_id.in_(seen_tmdb_ids)).all():
            if m.tmdb_id is not None:
                existing_by_tmdb_id[m.tmdb_id] = m

    titles_to_check = {item["_parsed_title"] for item in unique_items}
    existing_by_title_year: dict[tuple[str, Optional[int]], models.Movie] = {}
    for m in db.query(models.Movie).filter(models.Movie.title.in_(titles_to_check)).all():
        existing_by_title_year[(m.title, m.year)] = m

    new_rows: list[dict] = []
    claimed_tmdb_ids: set[int] = set(existing_by_tmdb_id.keys())
    dirty = False

    for item in unique_items:
        title = item["_parsed_title"]
        year = item["_parsed_year"]
        parsed_countries = item["_parsed_countries"]
        tmdb_id = item.get("id")
        genre_ids = item.get("genre_ids", [])
        genre_names = [genre_map[gid].lower() for gid in genre_ids if gid in genre_map]

        exists = (
            existing_by_tmdb_id.get(tmdb_id)
            if tmdb_id is not None
            else None
        ) or existing_by_title_year.get((title, year))

        if not exists:
            poster_path = item.get("poster_path")
            poster_url = f"{tmdb.TMDB_IMAGE_BASE_URL}{poster_path}" if poster_path else None

            new_rows.append(
                {
                    "tmdb_id": tmdb_id,
                    "title": title,
                    "year": year,
                    "genres": genre_names,
                    "countries": sorted(parsed_countries) if parsed_countries else None,
                    "poster_url": poster_url,
                    "rating": item.get("vote_average"),
                    "description": item.get("overview"),
                }
            )
            if tmdb_id is not None:
                claimed_tmdb_ids.add(tmdb_id)
        else:
            if (
                exists.tmdb_id is None
                and tmdb_id is not None
                and tmdb_id not in claimed_tmdb_ids
            ):
                exists.tmdb_id = tmdb_id
                claimed_tmdb_ids.add(tmdb_id)
                dirty = True
            if not exists.genres and genre_names:
                exists.genres = genre_names
                dirty = True
            if parsed_countries:
                merged_countries = sorted(set(exists.countries or []) | parsed_countries)
                if exists.countries != merged_countries:
                    exists.countries = merged_countries
                    dirty = True

    inserted_count = 0
    if new_rows:
        stmt = (
            pg_insert(models.Movie)
            .values(new_rows)
            .on_conflict_do_nothing()
            .returning(models.Movie.id)
        )
        inserted_ids = db.execute(stmt).scalars().all()
        inserted_count = len(inserted_ids)
        dirty = True

    if dirty:
        db.commit()
    return inserted_count


async def _fetch_tmdb_page(
    page: int,
    min_year: Optional[int],
    genres_list: list[str],
    genre_map: dict[int, str],
    genre_mode: str = "or",
    min_rating: Optional[float] = None,
    countries_list: Optional[list[str]] = None,
) -> list[dict]:
    if (
        min_year is not None
        or genres_list
        or (min_rating is not None and min_rating > 0)
        or countries_list
    ):
        genre_ids: Optional[list[int]] = None
        if genres_list:
            reverse_genre_map = {name.lower(): gid for gid, name in genre_map.items()}
            unique_genres = sorted(set(genres_list))
            genre_ids = [reverse_genre_map[g] for g in unique_genres if g in reverse_genre_map]
            if genre_map and (
                not genre_ids
                or (genre_mode == "and" and len(genre_ids) != len(unique_genres))
            ):
                return []

        if countries_list:
            per_country_lists: list[list[dict]] = []
            for idx in range(0, len(countries_list), 5):
                chunk = countries_list[idx : idx + 5]
                chunk_results = await asyncio.gather(
                    *[
                        tmdb.fetch_discover_movies(
                            page=page,
                            min_year=min_year,
                            genre_ids=genre_ids,
                            genre_mode=genre_mode,
                            min_rating=min_rating,
                            origin_countries=[code],
                        )
                        for code in chunk
                    ]
                )
                for code, items in zip(chunk, chunk_results):
                    tagged = []
                    for item in items:
                        copy_item = dict(item)
                        copy_item["_inferred_countries"] = [code]
                        tagged.append(copy_item)
                    per_country_lists.append(tagged)

            interleaved: list[dict] = []
            for row_group in itertools.zip_longest(*per_country_lists):
                for item in row_group:
                    if item is not None:
                        interleaved.append(item)
            return interleaved

        return await tmdb.fetch_discover_movies(
            page=page,
            min_year=min_year,
            genre_ids=genre_ids,
            genre_mode=genre_mode,
            min_rating=min_rating,
        )

    top_rated, now_playing, popular, trending = await asyncio.gather(
        tmdb.fetch_top_rated_movies(page=page),
        tmdb.fetch_now_playing_movies(page=page),
        tmdb.fetch_popular_movies(page=page),
        tmdb.fetch_trending_movies(page=page),
    )
    return top_rated + now_playing + popular + trending


async def populate_discover_movies(
    db: Session,
    page: int = 1,
    min_year: Optional[int] = None,
    genres: Optional[Union[str, List[str]]] = None,
    genre_mode: str = "or",
    min_rating: Optional[float] = None,
    countries: Optional[Union[str, List[str]]] = None,
) -> int:
    """Fetch movies from TMDB and add new ones to DB."""
    genres_list = _normalize_genres(genres)
    countries_list = _normalize_countries(countries)
    genre_map = await tmdb.fetch_genres()
    all_results = await _fetch_tmdb_page(
        page,
        min_year,
        genres_list,
        genre_map,
        genre_mode=genre_mode,
        min_rating=min_rating,
        countries_list=countries_list,
    )
    return _save_movies_to_db(db, all_results, genre_map)


async def discover_next_pages(
    db: Session,
    pages: int = 1,
    page: Optional[int] = None,
    min_year: Optional[int] = None,
    genres: Optional[Union[str, List[str]]] = None,
    min_rating: Optional[float] = None,
    countries: Optional[Union[str, List[str]]] = None,
) -> dict:
    genres_list = _normalize_genres(genres)
    countries_list = _normalize_countries(countries)
    key = _make_discover_key(
        min_year,
        genres_list,
        min_rating=min_rating,
        countries_list=countries_list,
    )
    start_page = page if page is not None else _get_next_discover_page(db, key)

    if start_page > TMDB_MAX_PAGE:
        return {
            "added": 0,
            "start_page": start_page,
            "pages": 0,
            "exhausted": True,
        }

    genre_map = await tmdb.fetch_genres()
    end_page = min(TMDB_MAX_PAGE, start_page + pages - 1)
    added = 0
    pages_fetched = 0
    last_non_empty_page: Optional[int] = None
    exhausted = False

    for current_page in range(start_page, end_page + 1):
        results = await _fetch_tmdb_page(
            current_page,
            min_year,
            genres_list,
            genre_map,
            min_rating=min_rating,
            countries_list=countries_list,
        )
        if not results:
            exhausted = True
            break
        pages_fetched += 1
        last_non_empty_page = current_page
        added += _save_movies_to_db(db, results, genre_map)

    if page is None:
        if last_non_empty_page is not None:
            _set_next_discover_page(db, key, last_non_empty_page + 1)
        if exhausted:
            _discover_cooldowns[key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS

    return {
        "added": added,
        "start_page": start_page,
        "pages": pages_fetched,
        "exhausted": exhausted or (last_non_empty_page == TMDB_MAX_PAGE),
    }


async def populate_discover_batch(
    pages: int = 3,
    min_year: Optional[int] = None,
    genres: Optional[Union[str, List[str]]] = None,
    db_session=None,
    genre_mode: str = "or",
    min_rating: Optional[float] = None,
    countries: Optional[Union[str, List[str]]] = None,
) -> int:
    """Загрузить несколько страниц фильмов из TMDB в фоне."""
    genres_list = _normalize_genres(genres)
    countries_list = _normalize_countries(countries)
    key = _make_discover_key(
        min_year,
        genres_list,
        genre_mode=genre_mode,
        min_rating=min_rating,
        countries_list=countries_list,
    )
    if key in _running_discover_keys:
        return 0

    if db_session is None:
        from .database import SessionLocal
        db_session = SessionLocal

    _running_discover_keys.add(key)
    try:
        def _read_start_page() -> int:
            db = db_session()
            try:
                return _get_next_discover_page(db, key)
            finally:
                db.close()

        start_page = await asyncio.to_thread(_read_start_page)
        if start_page > TMDB_MAX_PAGE:
            _discover_cooldowns[key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS
            return 0

        genre_map = await tmdb.fetch_genres()
        end_page = min(TMDB_MAX_PAGE, start_page + pages - 1)
        fetched_pages: list[tuple[int, list[dict]]] = []
        exhausted = False

        for current_page in range(start_page, end_page + 1):
            results = await _fetch_tmdb_page(
                current_page,
                min_year,
                genres_list,
                genre_map,
                genre_mode=genre_mode,
                min_rating=min_rating,
                countries_list=countries_list,
            )
            if not results:
                exhausted = True
                break
            fetched_pages.append((current_page, results))

        def _save_batch() -> int:
            db = db_session()
            added = 0
            try:
                for _, page_results in fetched_pages:
                    added += _save_movies_to_db(db, page_results, genre_map)
                if fetched_pages:
                    _set_next_discover_page(db, key, fetched_pages[-1][0] + 1)
                return added
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        total_added = await asyncio.to_thread(_save_batch)
        if total_added == 0 or exhausted:
            _discover_cooldowns[key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS
        return total_added
    except asyncio.CancelledError:
        raise
    except Exception as e:
        logger.warning("Error in background discover batch for %s: %r", key, e)
        _discover_cooldowns[key] = time.monotonic() + DISCOVER_ERROR_COOLDOWN_SECONDS
        return 0
    finally:
        _running_discover_keys.discard(key)


def get_active_genre_groups(db: Session, room_id: int) -> list[list[str]]:
    """Собрать уникальные непустые наборы жанров от пользователей комнаты."""
    users = db.query(models.User).filter(models.User.room_id == room_id).all()
    seen_keys: set[tuple[str, ...]] = set()
    unique_groups: list[list[str]] = []
    for u in users:
        norm = sorted(set(_normalize_genres(u.filter_genres)))
        if norm:
            tkey = tuple(norm)
            if tkey not in seen_keys:
                seen_keys.add(tkey)
                unique_groups.append(norm)
    return unique_groups


def _build_intersection_genre_combos(
    normalized_groups: list[list[str]],
    limit: int = 4,
) -> list[list[str]]:
    """Сформировать наборы жанров, удовлетворяющие всем группам участников (от простых к составным)."""
    if len(normalized_groups) < 2 or limit <= 0:
        return []

    seen: set[tuple[str, ...]] = set()
    combos: list[list[str]] = []

    common = sorted(set.intersection(*(set(g) for g in normalized_groups)))
    for g in common:
        tkey = (g,)
        if tkey not in seen:
            seen.add(tkey)
            combos.append([g])
            if len(combos) >= limit:
                return combos

    candidates: list[list[str]] = []
    seen_candidates: set[tuple[str, ...]] = set()
    for prod in itertools.product(*normalized_groups):
        combo = sorted(set(prod))
        tkey = tuple(combo)
        if tkey not in seen and tkey not in seen_candidates:
            seen_candidates.add(tkey)
            candidates.append(combo)

    candidates.sort(key=lambda c: (len(c), c))
    for combo in candidates:
        combos.append(combo)
        if len(combos) >= limit:
            break

    return combos


def get_active_country_groups(db: Session, room_id: int) -> list[list[str]]:
    """Собрать уникальные непустые наборы включённых стран от пользователей комнаты."""
    users = db.query(models.User).filter(models.User.room_id == room_id).all()
    seen_keys: set[tuple[str, ...]] = set()
    unique_groups: list[list[str]] = []
    for u in users:
        if _normalize_countries_mode(u.filter_countries_mode) != "include":
            continue
        norm = _normalize_countries(u.filter_countries)
        if norm:
            tkey = tuple(norm)
            if tkey not in seen_keys:
                seen_keys.add(tkey)
                unique_groups.append(norm)
    return unique_groups


async def _pick_verified_movie(
    db: Session,
    query,
    order_clauses: list,
    excluded_set: set[str],
) -> Optional[models.Movie]:
    if not excluded_set:
        return query.order_by(*order_clauses).first()

    failed_ids: set[int] = set()
    for _ in range(3):
        candidate_query = query
        if failed_ids:
            candidate_query = candidate_query.filter(~models.Movie.id.in_(failed_ids))
        candidates = candidate_query.order_by(*order_clauses).limit(5).all()
        if not candidates:
            return None

        if candidates[0].countries is not None and not (set(candidates[0].countries) & excluded_set):
            return candidates[0]

        to_enrich = [m for m in candidates if m.countries is None and m.tmdb_id]
        if to_enrich:
            fetched_lists = await asyncio.gather(
                *[tmdb.fetch_movie_countries(m.tmdb_id) for m in to_enrich]
            )
            dirty = False
            for movie_obj, fetched in zip(to_enrich, fetched_lists):
                if fetched is not None:
                    movie_obj.countries = fetched
                    dirty = True
                else:
                    failed_ids.add(movie_obj.id)
            if dirty:
                db.commit()

        for candidate in candidates:
            if candidate.countries is not None and not (set(candidate.countries) & excluded_set):
                return candidate

        if not to_enrich:
            break

    return None


async def get_next_movie(
    db: Session,
    user_id: int,
    room_id: int,
    min_year: Optional[int] = None,
    genre: Optional[Union[str, List[str]]] = None,
    genre_groups: Optional[list[list[str]]] = None,
    my_genres: Optional[List[str]] = None,
    min_rating: Optional[float] = None,
    countries: Optional[Union[str, List[str]]] = None,
    country_groups: Optional[list[list[str]]] = None,
    excluded_countries: Optional[Union[str, List[str]]] = None,
) -> Optional[models.Movie]:
    query = db.query(models.Movie)

    already_swiped = exists(
        select(1).where(
            models.Swipe.user_id == user_id,
            models.Swipe.movie_id == models.Movie.id,
        )
    )
    query = query.filter(~already_swiped)

    if min_year:
        query = query.filter(models.Movie.year >= min_year)

    if min_rating is not None and min_rating > 0:
        query = query.filter(
            models.Movie.rating.is_not(None),
            models.Movie.rating >= min_rating,
        )

    genres_list = _normalize_genres(genre)
    if genres_list:
        genre_filters = [models.Movie.genres.any(g) for g in genres_list]
        query = query.filter(or_(*genre_filters))

    countries_list = _normalize_countries(countries)
    if countries_list:
        country_filters = [models.Movie.countries.any(c) for c in countries_list]
        query = query.filter(or_(*country_filters))

    excluded_list = _normalize_countries(excluded_countries)
    excluded_set = set(excluded_list)
    if excluded_list:
        excluded_overlap = or_(*[models.Movie.countries.any(c) for c in excluded_list])
        query = query.filter(
            or_(
                and_(models.Movie.countries.is_(None), models.Movie.tmdb_id.is_not(None)),
                and_(models.Movie.countries.is_not(None), ~excluded_overlap),
            )
        )

    discover_countries = [c for c in countries_list if c not in excluded_set]
    contradictory_countries = bool(countries_list) and not discover_countries

    normalized_groups: list[list[str]] = []
    if genre_groups:
        for grp in genre_groups:
            norm_grp = sorted(set(_normalize_genres(grp)))
            if norm_grp:
                normalized_groups.append(norm_grp)

    intersection_expr = None
    if len(normalized_groups) >= 2:
        intersection_expr = and_(
            *[or_(*[models.Movie.genres.any(g) for g in grp]) for grp in normalized_groups]
        )

    normalized_country_groups: list[list[str]] = []
    if country_groups:
        for grp in country_groups:
            norm_grp = [c for c in _normalize_countries(grp) if c not in excluded_set]
            if norm_grp:
                normalized_country_groups.append(norm_grp)

    country_intersection_expr = None
    if len(normalized_country_groups) >= 2:
        country_intersection_expr = and_(
            *[or_(*[models.Movie.countries.any(c) for c in grp]) for grp in normalized_country_groups]
        )

    now_mono = time.monotonic()
    if intersection_expr is not None and not contradictory_countries:
        combos = _build_intersection_genre_combos(normalized_groups)
        intersection_count = query.filter(intersection_expr).limit(10).count()
        available_combo = None
        available_key = None
        for combo in combos:
            candidate_key = _make_discover_key(
                min_year,
                combo,
                genre_mode="and",
                min_rating=min_rating,
                countries_list=discover_countries,
            )
            if (
                candidate_key not in _running_discover_keys
                and now_mono >= _discover_cooldowns.get(candidate_key, 0.0)
            ):
                available_combo = combo
                available_key = candidate_key
                break

        if intersection_count == 0 and available_combo is not None and available_key is not None:
            next_and_page = _get_next_discover_page(db, available_key)
            if next_and_page <= TMDB_MAX_PAGE:
                added_and = await populate_discover_movies(
                    db,
                    page=next_and_page,
                    min_year=min_year,
                    genres=available_combo,
                    genre_mode="and",
                    min_rating=min_rating,
                    countries=discover_countries,
                )
                _set_next_discover_page(db, available_key, next_and_page + 1)
                if added_and == 0:
                    _discover_cooldowns[available_key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS
            else:
                _discover_cooldowns[available_key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS
        elif 0 < intersection_count < 10 and available_combo is not None:
            from .database import SessionLocal

            and_task = asyncio.create_task(
                populate_discover_batch(
                    pages=2,
                    min_year=min_year,
                    genres=available_combo,
                    db_session=SessionLocal,
                    genre_mode="and",
                    min_rating=min_rating,
                    countries=discover_countries,
                )
            )
            _background_tasks.add(and_task)
            and_task.add_done_callback(_background_tasks.discard)

    partner_liked_exists = (
        db.query(models.Swipe.id)
        .join(models.User, models.User.id == models.Swipe.user_id)
        .filter(
            models.Swipe.movie_id == models.Movie.id,
            models.Swipe.user_id != user_id,
            models.User.room_id == room_id,
            models.Swipe.is_liked.is_(True),
        )
        .exists()
    )

    my_genres_norm = sorted(set(_normalize_genres(my_genres)))
    order_clauses = []
    if intersection_expr is not None:
        order_clauses.append(case((and_(partner_liked_exists, intersection_expr), 0), else_=1))
        order_clauses.append(case((intersection_expr, 0), else_=1))
        if country_intersection_expr is not None:
            order_clauses.append(case((country_intersection_expr, 0), else_=1))
        order_clauses.append(case((partner_liked_exists, 0), else_=1))
        if my_genres_norm:
            order_clauses.append(
                case((or_(*[models.Movie.genres.any(g) for g in my_genres_norm]), 0), else_=1)
            )
    else:
        if country_intersection_expr is not None:
            order_clauses.append(case((and_(partner_liked_exists, country_intersection_expr), 0), else_=1))
            order_clauses.append(case((country_intersection_expr, 0), else_=1))
        order_clauses.append(case((partner_liked_exists, 0), else_=1))
    if excluded_set:
        order_clauses.append(case((models.Movie.countries.is_not(None), 0), else_=1))
    order_clauses.append(models.Movie.id)

    movie = await _pick_verified_movie(db, query, order_clauses, excluded_set)

    key = _make_discover_key(
        min_year,
        genres_list,
        min_rating=min_rating,
        countries_list=discover_countries,
    )
    now_mono = time.monotonic()
    if (
        movie is None
        and not contradictory_countries
        and key not in _running_discover_keys
        and now_mono >= _discover_cooldowns.get(key, 0.0)
    ):
        next_page = _get_next_discover_page(db, key)
        if next_page <= TMDB_MAX_PAGE:
            added_sync = await populate_discover_movies(
                db,
                page=next_page,
                min_year=min_year,
                genres=genres_list,
                min_rating=min_rating,
                countries=discover_countries,
            )
            _set_next_discover_page(db, key, next_page + 1)
            if added_sync == 0:
                _discover_cooldowns[key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS
            movie = await _pick_verified_movie(db, query, order_clauses, excluded_set)
        else:
            _discover_cooldowns[key] = time.monotonic() + DISCOVER_COOLDOWN_SECONDS

    count = query.limit(20).count()
    now_mono = time.monotonic()
    if (
        count < 20
        and not contradictory_countries
        and key not in _running_discover_keys
        and now_mono >= _discover_cooldowns.get(key, 0.0)
    ):
        from .database import SessionLocal

        task = asyncio.create_task(
            populate_discover_batch(
                pages=3,
                min_year=min_year,
                genres=genres_list,
                db_session=SessionLocal,
                min_rating=min_rating,
                countries=discover_countries,
            )
        )
        _background_tasks.add(task)
        task.add_done_callback(_background_tasks.discard)

    if my_genres_norm and not contradictory_countries:
        my_key = _make_discover_key(
            min_year,
            my_genres_norm,
            min_rating=min_rating,
            countries_list=discover_countries,
        )
        my_count = (
            query.filter(or_(*[models.Movie.genres.any(g) for g in my_genres_norm]))
            .limit(10)
            .count()
        )
        if (
            my_count < 10
            and my_key not in _running_discover_keys
            and now_mono >= _discover_cooldowns.get(my_key, 0.0)
        ):
            from .database import SessionLocal

            my_task = asyncio.create_task(
                populate_discover_batch(
                    pages=2,
                    min_year=min_year,
                    genres=my_genres_norm,
                    db_session=SessionLocal,
                    min_rating=min_rating,
                    countries=discover_countries,
                )
            )
            _background_tasks.add(my_task)
            my_task.add_done_callback(_background_tasks.discard)

    if movie and not movie.poster_url:
        poster_url = await tmdb.fetch_poster_url(movie.title, movie.year)
        if poster_url:
            movie.poster_url = poster_url
            db.commit()
            db.refresh(movie)

    if movie and movie.countries is None and movie.tmdb_id:
        fetched_countries = await tmdb.fetch_movie_countries(movie.tmdb_id)
        if fetched_countries is not None:
            movie.countries = fetched_countries
            db.commit()
            db.refresh(movie)

    return movie


def clear_user_swipes(db: Session, user_id: int) -> None:
    db.query(models.Swipe).filter(models.Swipe.user_id == user_id).delete()
    db.commit()


def get_active_users(db: Session, room_id: int) -> List[models.User]:
    return (
        db.query(models.User)
        .filter(models.User.room_id == room_id)
        .order_by(models.User.id)
        .all()
    )


def delete_user(db: Session, user_id: int) -> None:
    """Удалить пользователя, все его оценки и пустую комнату."""
    user = get_user(db, user_id)
    room_id = user.room_id if user else None
    db.query(models.Swipe).filter(models.Swipe.user_id == user_id).delete()
    db.query(models.User).filter(models.User.id == user_id).delete()
    if room_id is not None:
        remaining = db.query(models.User.id).filter(models.User.room_id == room_id).count()
        if remaining == 0:
            db.query(models.Room).filter(models.Room.id == room_id).delete()
    db.commit()


def _as_utc_dt(dt: Optional[datetime]) -> datetime:
    if dt is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_user_matches(db: Session, user_id: int, room_id: int) -> list[dict]:
    """Вернуть все фильмы со взаимными лайками текущего пользователя в его комнате."""
    my_likes = {
        row.movie_id: row.created_at
        for row in db.query(models.Swipe.movie_id, models.Swipe.created_at)
        .filter(
            models.Swipe.user_id == user_id,
            models.Swipe.is_liked.is_(True),
        )
        .all()
    }
    if not my_likes:
        return []

    other_likes = (
        db.query(models.Swipe.movie_id, models.Swipe.created_at, models.User.username)
        .join(models.User, models.User.id == models.Swipe.user_id)
        .filter(
            models.Swipe.movie_id.in_(my_likes.keys()),
            models.Swipe.user_id != user_id,
            models.User.room_id == room_id,
            models.Swipe.is_liked.is_(True),
        )
        .all()
    )
    if not other_likes:
        return []

    grouped: dict[int, dict] = {}
    for row in other_likes:
        entry = grouped.get(row.movie_id)
        if entry is None:
            entry = {
                "users": set(),
                "matched_at": my_likes[row.movie_id],
            }
            grouped[row.movie_id] = entry
        entry["users"].add(row.username)
        if _as_utc_dt(row.created_at) > _as_utc_dt(entry["matched_at"]):
            entry["matched_at"] = row.created_at

    movies_by_id = {
        m.id: m
        for m in db.query(models.Movie).filter(models.Movie.id.in_(grouped.keys())).all()
    }

    matches = [
        {
            "movie": movies_by_id[movie_id],
            "matched_with": sorted(info["users"]),
            "matched_at": info["matched_at"],
        }
        for movie_id, info in grouped.items()
        if movie_id in movies_by_id
    ]
    matches.sort(key=lambda item: _as_utc_dt(item["matched_at"]), reverse=True)
    return matches


def undo_last_swipe(db: Session, user_id: int) -> Optional[dict]:
    """Отменить последний свайп пользователя и вернуть оценённый фильм."""
    swipe = (
        db.query(models.Swipe)
        .filter(models.Swipe.user_id == user_id)
        .order_by(models.Swipe.created_at.desc(), models.Swipe.id.desc())
        .first()
    )
    if swipe is None:
        return None
    movie = swipe.movie
    if movie is None:
        return None
    was_liked = bool(swipe.is_liked)
    db.delete(swipe)
    db.commit()
    return {"movie": movie, "was_liked": was_liked}


def get_effective_filters(db: Session, user_id: int, room_id: int) -> dict:
    """Объединить фильтры участников комнаты: min по свежести, max по рейтингу, union по жанрам и странам."""
    users = db.query(models.User).filter(models.User.room_id == room_id).all()
    me = next((u for u in users if u.id == user_id), None)

    my_max_age = me.filter_max_age if me else None
    my_min_rating = me.filter_min_rating if me else None
    my_genre_set = set(_normalize_genres(me.filter_genres if me else None))
    my_countries = _normalize_countries(me.filter_countries if me else None)
    my_countries_mode = _normalize_countries_mode(me.filter_countries_mode if me else None)

    my_included_set = set(my_countries) if my_countries_mode == "include" else set()
    my_excluded_set = set(my_countries) if my_countries_mode == "exclude" else set()

    all_max_ages = [u.filter_max_age for u in users if u.filter_max_age is not None]
    effective_max_age = min(all_max_ages) if all_max_ages else DEFAULT_MAX_AGE

    all_min_ratings = [u.filter_min_rating for u in users if u.filter_min_rating is not None]
    effective_min_rating = max(all_min_ratings) if all_min_ratings else None

    other_genre_set: set[str] = set()
    other_included_set: set[str] = set()
    other_excluded_set: set[str] = set()
    for u in users:
        if u.id != user_id:
            other_genre_set.update(_normalize_genres(u.filter_genres))
            u_countries = _normalize_countries(u.filter_countries)
            if _normalize_countries_mode(u.filter_countries_mode) == "exclude":
                other_excluded_set.update(u_countries)
            else:
                other_included_set.update(u_countries)

    effective_genres = sorted(my_genre_set | other_genre_set)
    partner_genres = sorted(other_genre_set - my_genre_set)

    effective_countries = sorted(my_included_set | other_included_set)
    effective_excluded_countries = sorted(my_excluded_set | other_excluded_set)
    partner_countries = sorted(other_included_set - my_included_set)
    partner_excluded_countries = sorted(other_excluded_set - my_excluded_set)

    return {
        "my": {
            "max_age": my_max_age,
            "genres": sorted(my_genre_set),
            "min_rating": my_min_rating,
            "countries": my_countries,
            "countries_mode": my_countries_mode,
        },
        "effective": {
            "max_age": effective_max_age,
            "genres": effective_genres,
            "min_rating": effective_min_rating,
            "countries": effective_countries,
            "excluded_countries": effective_excluded_countries,
        },
        "partner_genres": partner_genres,
        "partner_countries": partner_countries,
        "partner_excluded_countries": partner_excluded_countries,
        "participants": len(users),
    }


def update_user_filters(
    db: Session,
    user_id: int,
    room_id: int,
    max_age: Optional[int],
    genres: List[str],
    min_rating: Optional[float] = None,
    countries: Optional[List[str]] = None,
    countries_mode: str = "include",
) -> dict:
    """Сохранить фильтры текущего пользователя и вернуть обновлённое объединение по комнате."""
    user = get_user(db, user_id)
    if user is not None:
        user.filter_max_age = max_age
        user.filter_genres = sorted(set(_normalize_genres(genres)))
        user.filter_min_rating = min_rating
        user.filter_countries = _normalize_countries(countries)
        user.filter_countries_mode = _normalize_countries_mode(countries_mode)
        db.commit()
    return get_effective_filters(db, user_id, room_id)
