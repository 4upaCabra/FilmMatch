import pytest
from fastapi.testclient import TestClient

from app import crud, main, models, tmdb
from app.database import get_db


@pytest.fixture()
def client(db_session, monkeypatch):
    main.pin_attempt_limiter.clear()
    main.room_create_limiter.clear()
    main.discover_limiter.clear()

    async def noop_async(*_args, **_kwargs):
        return None

    async def fake_genres():
        return {28: "Боевик", 35: "Комедия", 18: "Драма", 53: "Триллер"}

    async def fake_discover_movies(*_args, **_kwargs):
        return []

    async def fake_movie_countries(*_args, **_kwargs):
        return ["US"]

    async def fake_populate(*_args, **_kwargs):
        return 0

    monkeypatch.setattr(tmdb, "init_client", noop_async)
    monkeypatch.setattr(tmdb, "close_client", noop_async)
    monkeypatch.setattr(tmdb, "fetch_genres", fake_genres)
    monkeypatch.setattr(tmdb, "fetch_discover_movies", fake_discover_movies)
    monkeypatch.setattr(tmdb, "fetch_movie_countries", fake_movie_countries)
    monkeypatch.setattr(crud, "populate_discover_movies", fake_populate)
    monkeypatch.setattr(crud, "populate_discover_batch", fake_populate)

    def override_get_db():
        yield db_session

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(main.app) as test_client:
            yield test_client
    finally:
        main.app.dependency_overrides.clear()


def _seed_movies(db_session):
    movies = [
        models.Movie(
            tmdb_id=101,
            title="Новый хит",
            year=2025,
            genres=["комедия", "драма"],
            countries=["FR", "US"],
            rating=8.2,
            poster_url="https://example.com/101.jpg",
            description="Описание нового хита",
        ),
        models.Movie(
            tmdb_id=102,
            title="Средний боевик",
            year=2024,
            genres=["боевик"],
            countries=["US"],
            rating=6.5,
            poster_url="https://example.com/102.jpg",
            description="Описание боевика",
        ),
        models.Movie(
            tmdb_id=103,
            title="Старая классика",
            year=2010,
            genres=["драма"],
            countries=["RU"],
            rating=8.5,
            poster_url="https://example.com/103.jpg",
            description="Описание классики",
        ),
    ]
    db_session.add_all(movies)
    db_session.commit()
    for m in movies:
        db_session.refresh(m)
    return movies


def test_health(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_rooms_pin_rate_limit_and_relogin(client):
    resp = client.post("/rooms", json={"username": "Alice", "pin": "4321"})
    assert resp.status_code == 200
    alice_data = resp.json()
    assert alice_data["username"] == "Alice"

    # Re-joining under the same username restores the session
    rejoin = client.post("/rooms/join", json={"username": "Alice", "pin": "4321"})
    assert rejoin.status_code == 200
    assert rejoin.json()["user_id"] == alice_data["user_id"]

    # Repeated 409 conflicts on POST /rooms count against pin_attempt_limiter
    for _ in range(10):
        conflict = client.post("/rooms", json={"username": "Eve", "pin": "4321"})
        assert conflict.status_code == 409

    blocked_create = client.post("/rooms", json={"username": "Eve", "pin": "9999"})
    assert blocked_create.status_code == 429

    blocked_join = client.post("/rooms/join", json={"username": "Eve", "pin": "4321"})
    assert blocked_join.status_code == 429


def test_joint_filters_matching_undo_and_room_state(client, db_session):
    movies = _seed_movies(db_session)

    alice = client.post("/rooms", json={"username": "Alice", "pin": "5678"}).json()
    bob = client.post("/rooms/join", json={"username": "Bob", "pin": "5678"}).json()
    other_room = client.post("/rooms", json={"username": "Carl", "pin": "8765"}).json()

    alice_h = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_h = {"Authorization": f"Bearer {bob['access_token']}"}
    carl_h = {"Authorization": f"Bearer {other_room['access_token']}"}

    # Default effective max_age is 5
    init_state = client.get("/room/state", headers=alice_h)
    assert init_state.status_code == 200
    assert init_state.json()["filters"]["effective"]["max_age"] == 5
    assert init_state.json()["filters"]["effective"]["min_rating"] is None
    assert [u["username"] for u in init_state.json()["users"]] == ["Alice", "Bob"]

    # Alice sets min_rating=7.0, max_age=10, genres=["драма"], countries=["fr"]
    upd_a = client.put(
        "/users/me/filters",
        json={"max_age": 10, "genres": ["драма"], "min_rating": 7.0, "countries": ["fr"]},
        headers=alice_h,
    )
    assert upd_a.status_code == 200

    # Bob sets max_age=3, min_rating=8.0, genres=["комедия"], countries=["us"]
    # -> effective max_age=3, min_rating=8.0, countries=["FR", "US"]
    upd_b = client.put(
        "/users/me/filters",
        json={"max_age": 3, "genres": ["комедия"], "min_rating": 8.0, "countries": ["us"]},
        headers=bob_h,
    )
    assert upd_b.status_code == 200
    eff = upd_b.json()["effective"]
    assert eff["max_age"] == 3
    assert eff["min_rating"] == 8.0
    assert eff["genres"] == ["драма", "комедия"]
    assert eff["countries"] == ["FR", "US"]
    assert upd_b.json()["partner_countries"] == ["FR"]

    # Only "Новый хит" (year=2025, rating=8.2, countries=["FR", "US"]) satisfies effective filters
    nxt = client.get("/movies/next", headers=alice_h)
    assert nxt.status_code == 200
    assert nxt.json()["id"] == movies[0].id
    assert nxt.json()["countries"] == ["FR", "US"]

    # Carl in another room likes movie[0] -> does NOT match Alice
    client.post("/swipe", json={"movie_id": movies[0].id, "is_liked": True}, headers=carl_h)

    swipe_a = client.post(
        "/swipe", json={"movie_id": movies[0].id, "is_liked": True}, headers=alice_h
    )
    assert swipe_a.status_code == 200
    assert swipe_a.json()["is_match"] is False

    swipe_b = client.post(
        "/swipe", json={"movie_id": movies[0].id, "is_liked": True}, headers=bob_h
    )
    assert swipe_b.status_code == 200
    assert swipe_b.json()["is_match"] is True

    # Unified room state reflects the match and country filters
    state_a = client.get("/room/state", headers=alice_h).json()
    assert len(state_a["matches"]) == 1
    assert state_a["matches"][0]["movie"]["id"] == movies[0].id
    assert state_a["matches"][0]["movie"]["countries"] == ["FR", "US"]
    assert state_a["matches"][0]["matched_with"] == ["Bob"]
    assert state_a["filters"]["effective"]["countries"] == ["FR", "US"]
    assert state_a["filters"]["partner_countries"] == ["US"]

    # Undo Bob's swipe removes the match and returns the movie
    undo = client.delete("/swipes/last", headers=bob_h)
    assert undo.status_code == 200
    assert undo.json()["movie"]["id"] == movies[0].id
    assert undo.json()["was_liked"] is True

    assert client.delete("/swipes/last", headers=bob_h).status_code == 404
    assert client.get("/room/state", headers=alice_h).json()["matches"] == []


def test_exclude_countries_and_mixed_room_filters(client, db_session, monkeypatch):
    movies = _seed_movies(db_session)
    extra = [
        models.Movie(
            tmdb_id=104,
            title="Немецкая лента",
            year=2025,
            genres=["драма"],
            countries=None,
            rating=8.1,
            poster_url="https://example.com/104.jpg",
            description="Описание немецкой ленты",
        ),
        models.Movie(
            tmdb_id=105,
            title="Скрытый Голливуд",
            year=2025,
            genres=["драма"],
            countries=None,
            rating=8.4,
            poster_url="https://example.com/105.jpg",
            description="Описание скрытого фильма США",
        ),
    ]
    db_session.add_all(extra)
    db_session.commit()
    for m in extra:
        db_session.refresh(m)

    async def fake_countries_by_id(tmdb_id: int):
        if tmdb_id == 104:
            return ["DE"]
        if tmdb_id == 105:
            return ["US"]
        return ["US"]

    monkeypatch.setattr(tmdb, "fetch_movie_countries", fake_countries_by_id)

    alice = client.post("/rooms", json={"username": "Alice", "pin": "2468"}).json()
    bob = client.post("/rooms/join", json={"username": "Bob", "pin": "2468"}).json()
    alice_h = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_h = {"Authorization": f"Bearer {bob['access_token']}"}

    # Bob excludes US -> movies with US (101, 102, and lazily-enriched 105) must be skipped
    upd_b = client.put(
        "/users/me/filters",
        json={"max_age": 20, "genres": [], "countries": ["us"], "countries_mode": "exclude"},
        headers=bob_h,
    )
    assert upd_b.status_code == 200
    assert upd_b.json()["my"]["countries_mode"] == "exclude"
    assert upd_b.json()["effective"]["excluded_countries"] == ["US"]

    picked_bob = client.get("/movies/next", headers=bob_h)
    assert picked_bob.status_code == 200
    assert picked_bob.json()["id"] == movies[2].id
    assert picked_bob.json()["countries"] == ["RU"]

    # After swiping RU, lazy enrichment checks 104 (DE) and 105 (US), skips US and returns DE
    client.post("/swipe", json={"movie_id": movies[2].id, "is_liked": False}, headers=bob_h)
    picked_bob_2 = client.get("/movies/next", headers=bob_h)
    assert picked_bob_2.status_code == 200
    assert picked_bob_2.json()["id"] == extra[0].id
    assert picked_bob_2.json()["countries"] == ["DE"]

    # Alice includes FR and DE while Bob excludes FR -> mixed room excludes FR and shows DE
    client.put(
        "/users/me/filters",
        json={"max_age": 20, "genres": [], "countries": ["fr", "de"], "countries_mode": "include"},
        headers=alice_h,
    )
    client.put(
        "/users/me/filters",
        json={"max_age": 20, "genres": [], "countries": ["fr"], "countries_mode": "exclude"},
        headers=bob_h,
    )
    state_a = client.get("/room/state", headers=alice_h).json()
    assert state_a["filters"]["effective"]["countries"] == ["DE", "FR"]
    assert state_a["filters"]["effective"]["excluded_countries"] == ["FR"]
    assert state_a["filters"]["partner_excluded_countries"] == ["FR"]

    nxt_mixed = client.get("/movies/next", headers=alice_h)
    assert nxt_mixed.status_code == 200
    assert nxt_mixed.json()["id"] == extra[0].id
    assert nxt_mixed.json()["countries"] == ["DE"]
