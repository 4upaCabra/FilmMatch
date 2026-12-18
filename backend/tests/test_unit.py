import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app import auth, crud, rate_limit, schemas, tmdb


def test_pin_hashing_and_lookup():
    pin = "4821"
    hashed = auth.hash_pin(pin)
    assert "$" in hashed
    assert auth.verify_pin(pin, hashed) is True
    assert auth.verify_pin("0000", hashed) is False
    assert auth.verify_pin(pin, "malformed") is False

    lookup_a = auth.compute_pin_lookup(pin)
    lookup_b = auth.compute_pin_lookup(pin)
    assert lookup_a == lookup_b
    assert len(lookup_a) == 64
    assert lookup_a != auth.compute_pin_lookup("1234")


def test_jwt_create_and_decode():
    token = auth.create_access_token(
        {"sub": "Alice", "user_id": 7, "room_id": 3, "room_code": "XYZ123"}
    )
    decoded = auth.decode_access_token(token)
    assert decoded is not None
    assert decoded.username == "Alice"
    assert decoded.user_id == 7
    assert decoded.room_id == 3
    assert decoded.room_code == "XYZ123"

    expired = auth.create_access_token(
        {"sub": "Alice", "user_id": 7, "room_id": 3},
        expires_delta=timedelta(seconds=-10),
    )
    assert auth.decode_access_token(expired) is None
    assert auth.decode_access_token("not.a.jwt") is None


def test_sliding_window_limiter():
    limiter = rate_limit.SlidingWindowLimiter(max_attempts=3, window_seconds=10.0)
    assert limiter.is_limited("ip1", now=100.0) is False

    limiter.record("ip1", now=100.0)
    limiter.record("ip1", now=102.0)
    limiter.record("ip1", now=105.0)
    assert limiter.is_limited("ip1", now=106.0) is True
    assert limiter.is_limited("ip2", now=106.0) is False

    # First entry (100.0) expires at >110.0
    assert limiter.is_limited("ip1", now=110.5) is False

    limiter.record("ip1", now=110.5)
    assert limiter.is_limited("ip1", now=111.0) is True
    limiter.reset("ip1")
    assert limiter.is_limited("ip1", now=111.0) is False


def test_get_client_ip_trusts_private_proxy_only():
    private_req = SimpleNamespace(
        client=SimpleNamespace(host="172.18.0.5"),
        headers={"x-real-ip": "203.0.113.42"},
    )
    assert rate_limit.get_client_ip(private_req) == "203.0.113.42"

    public_req = SimpleNamespace(
        client=SimpleNamespace(host="198.51.100.9"),
        headers={"x-real-ip": "1.2.3.4"},
    )
    assert rate_limit.get_client_ip(public_req) == "198.51.100.9"

    no_client_req = SimpleNamespace(client=None, headers={"x-real-ip": "1.2.3.4"})
    assert rate_limit.get_client_ip(no_client_req) == "unknown"


def test_build_intersection_genre_combos():
    assert crud._build_intersection_genre_combos([["комедия"]]) == []

    # Shared genre appears first as a 1-genre combo
    combos_shared = crud._build_intersection_genre_combos(
        [["драма", "комедия"], ["комедия", "боевик"]]
    )
    assert combos_shared[0] == ["комедия"]
    assert ["боевик", "драма"] in combos_shared

    # Disjoint groups produce cross pairs without collapsing all genres into one AND query
    combos_disjoint = crud._build_intersection_genre_combos(
        [["комедия", "драма"], ["фантастика", "триллер"]],
        limit=4,
    )
    assert len(combos_disjoint) == 4
    assert all(len(c) == 2 for c in combos_disjoint)
    assert ["комедия", "фантастика"] in combos_disjoint


def test_make_discover_key_and_helpers():
    assert crud._make_discover_key() == "general"
    k1 = crud._make_discover_key(2020, ["драма", "боевик"], min_rating=7.0)
    k2 = crud._make_discover_key(2020, ["боевик", "драма"], min_rating=7)
    k3 = crud._make_discover_key(2020, ["боевик", "драма"], min_rating=8.0)
    assert k1 == k2
    assert k1 != k3
    assert crud._make_discover_key(2020, ["драма"], genre_mode="and") != crud._make_discover_key(
        2020, ["драма"], genre_mode="or"
    )

    naive = datetime(2025, 1, 2, 12, 0)
    aware = datetime(2025, 1, 2, 15, 0, tzinfo=timezone(timedelta(hours=3)))
    assert crud._as_utc_dt(naive) == crud._as_utc_dt(aware)
    assert crud._normalize_genres([" Драма ", "", "Комедия"]) == ["драма", "комедия"]
    assert crud._normalize_countries([" us ", "FR", "us", "invalid", "12"]) == ["FR", "US"]
    assert crud._normalize_countries_mode(None) == "include"
    assert crud._normalize_countries_mode(" EXCLUDE ") == "exclude"
    assert crud._normalize_countries_mode("unknown") == "include"
    assert crud._make_discover_key(2020, ["драма"], countries_list=["US", "FR"]) == (
        "filter:2020:драма::FR,US"
    )


def test_schemas_validation():
    req = schemas.RoomCreateRequest(username=" Alex ", pin=" 1234 ")
    assert req.username == "Alex"
    assert req.pin == "1234"

    with pytest.raises(ValidationError):
        schemas.RoomCreateRequest(username="Alex", pin="12ab")

    flt = schemas.UserFiltersUpdate(
        max_age=10,
        genres=["драма"],
        min_rating=7.5,
        countries=["US", "FR"],
        countries_mode="exclude",
    )
    assert flt.min_rating == 7.5
    assert flt.countries == ["US", "FR"]
    assert flt.countries_mode == "exclude"

    with pytest.raises(ValidationError):
        schemas.UserFiltersUpdate(countries_mode="invalid")

    with pytest.raises(ValidationError):
        schemas.UserFiltersUpdate(min_rating=11.0)


def test_tmdb_discover_includes_min_rating_and_origin_countries(monkeypatch):
    captured = {}

    async def fake_fetch(endpoint, params):
        captured["endpoint"] = endpoint
        captured["params"] = params
        return {"results": []}

    monkeypatch.setattr(tmdb, "_fetch_from_tmdb", fake_fetch)
    asyncio.run(
        tmdb.fetch_discover_movies(
            page=2,
            min_year=2021,
            genre_ids=[28, 35],
            genre_mode="and",
            min_rating=7.0,
            origin_countries=["FR", "US"],
        )
    )
    assert captured["endpoint"] == "/discover/movie"
    assert captured["params"]["primary_release_date.gte"] == "2021-01-01"
    assert captured["params"]["with_genres"] == "28,35"
    assert captured["params"]["vote_average.gte"] == 7.0
    assert captured["params"]["vote_count.gte"] == 50
    assert captured["params"]["with_origin_country"] == "FR|US"


def test_tmdb_fetch_movie_countries(monkeypatch):
    async def fake_origin(_endpoint, _params):
        return {"origin_country": ["fr", "us", "FR"]}

    monkeypatch.setattr(tmdb, "_fetch_from_tmdb", fake_origin)
    assert asyncio.run(tmdb.fetch_movie_countries(101)) == ["FR", "US"]

    async def fake_prod(_endpoint, _params):
        return {
            "production_countries": [
                {"iso_3166_1": "GB", "name": "United Kingdom"},
                {"iso_3166_1": "US", "name": "United States"},
            ]
        }

    monkeypatch.setattr(tmdb, "_fetch_from_tmdb", fake_prod)
    assert asyncio.run(tmdb.fetch_movie_countries(102)) == ["GB", "US"]

    async def fake_empty(_endpoint, _params):
        return {}

    monkeypatch.setattr(tmdb, "_fetch_from_tmdb", fake_empty)
    assert asyncio.run(tmdb.fetch_movie_countries(103)) is None
