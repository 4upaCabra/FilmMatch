import logging
import os
from typing import Optional
import httpx

logger = logging.getLogger(__name__)

TMDB_BASE_URL = "https://api.themoviedb.org/3"
TMDB_IMAGE_BASE_URL = "https://image.tmdb.org/t/p/w500"

_PLACEHOLDER_VALUES = {"your_bearer_token_here", "your_api_key_here"}

_genre_cache: Optional[dict[int, str]] = None
_client: Optional[httpx.AsyncClient] = None


def _get_bearer_token() -> Optional[str]:
    token = (os.getenv("TMDB_BEARER_TOKEN") or "").strip()
    if not token or token in _PLACEHOLDER_VALUES:
        return None
    return token


def _get_api_key() -> Optional[str]:
    api_key = (os.getenv("TMDB_API_KEY") or "").strip()
    if not api_key or api_key in _PLACEHOLDER_VALUES:
        return None
    return api_key


def _build_client() -> httpx.AsyncClient:
    headers = {}
    bearer_token = _get_bearer_token()
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token}"

    proxy = (os.getenv("TMDB_PROXY_URL") or "").strip() or None

    return httpx.AsyncClient(
        base_url=TMDB_BASE_URL,
        headers=headers,
        proxy=proxy,
        timeout=httpx.Timeout(10.0),
        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
    )


async def init_client() -> None:
    global _client
    if _client is not None:
        return
    if not _get_bearer_token() and not _get_api_key():
        logger.warning("Neither TMDB_BEARER_TOKEN nor TMDB_API_KEY is configured; TMDB requests will fail.")
    _client = _build_client()


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def _fetch_from_tmdb(endpoint: str, params: dict) -> dict:
    req_params = dict(params)
    if not _get_bearer_token():
        api_key = _get_api_key()
        if api_key:
            req_params["api_key"] = api_key

    try:
        if _client is not None:
            response = await _client.get(endpoint, params=req_params)
            response.raise_for_status()
            return response.json()

        async with _build_client() as client:
            response = await client.get(endpoint, params=req_params)
            response.raise_for_status()
            return response.json()
    except Exception as e:
        logger.warning("Error fetching from TMDB endpoint %s: %r", endpoint, e)
        return {}


async def fetch_poster_url(title: str, year: Optional[int] = None) -> Optional[str]:
    params: dict = {"query": title, "language": "ru-RU"}
    if year:
        params["primary_release_year"] = year

    data = await _fetch_from_tmdb("/search/movie", params)
    results = data.get("results", [])

    if not results and year:
        params.pop("primary_release_year", None)
        data = await _fetch_from_tmdb("/search/movie", params)
        results = data.get("results", [])

    if results:
        poster_path = results[0].get("poster_path")
        if poster_path:
            return f"{TMDB_IMAGE_BASE_URL}{poster_path}"
    return None


async def fetch_top_rated_movies(page: int = 1) -> list:
    data = await _fetch_from_tmdb("/movie/top_rated", {"language": "ru-RU", "page": page})
    return data.get("results", [])


async def fetch_now_playing_movies(page: int = 1) -> list:
    data = await _fetch_from_tmdb("/movie/now_playing", {"language": "ru-RU", "page": page})
    return data.get("results", [])


async def fetch_popular_movies(page: int = 1) -> list:
    data = await _fetch_from_tmdb("/movie/popular", {"language": "ru-RU", "page": page})
    return data.get("results", [])


async def fetch_trending_movies(page: int = 1) -> list:
    data = await _fetch_from_tmdb("/trending/movie/day", {"language": "ru-RU", "page": page})
    return data.get("results", [])


async def fetch_discover_movies(
    page: int = 1,
    min_year: Optional[int] = None,
    genre_ids: Optional[list[int]] = None,
    genre_mode: str = "or",
    min_rating: Optional[float] = None,
    origin_countries: Optional[list[str]] = None,
) -> list:
    params: dict = {
        "language": "ru-RU",
        "page": page,
        "sort_by": "popularity.desc",
        "include_adult": "false",
    }
    if min_year is not None:
        params["primary_release_date.gte"] = f"{min_year}-01-01"
    if genre_ids:
        sep = "," if genre_mode == "and" else "|"
        params["with_genres"] = sep.join(str(gid) for gid in genre_ids)
    if min_rating is not None and min_rating > 0:
        params["vote_average.gte"] = round(min_rating, 1)
        params["vote_count.gte"] = 50
    if origin_countries:
        params["with_origin_country"] = "|".join(origin_countries)

    data = await _fetch_from_tmdb("/discover/movie", params)
    return data.get("results", [])


async def fetch_movie_countries(tmdb_id: int) -> Optional[list[str]]:
    data = await _fetch_from_tmdb(f"/movie/{tmdb_id}", {"language": "ru-RU"})
    if not data:
        return None
    raw = data.get("origin_country") or []
    if not raw:
        raw = [
            c.get("iso_3166_1")
            for c in (data.get("production_countries") or [])
            if isinstance(c, dict) and c.get("iso_3166_1")
        ]
    normalized = sorted(
        {
            code.strip().upper()
            for code in raw
            if isinstance(code, str) and len(code.strip()) == 2 and code.strip().isalpha() and code.strip().isascii()
        }
    )
    return normalized


async def fetch_genres() -> dict[int, str]:
    global _genre_cache
    if _genre_cache:
        return _genre_cache

    data = await _fetch_from_tmdb("/genre/movie/list", {"language": "ru-RU"})
    genres = data.get("genres", [])
    if genres:
        _genre_cache = {g["id"]: g["name"] for g in genres}
        return _genre_cache
    return {}
