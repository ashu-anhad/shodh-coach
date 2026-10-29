from redis.exceptions import ConnectionError as RedisConnectionError

from app.core.redis import get_redis


def test_health_ok_with_db_and_redis_up(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_health_returns_503_when_redis_down(client):
    class DownRedis:
        def ping(self):
            raise RedisConnectionError("down")

    client.app.dependency_overrides[get_redis] = lambda: DownRedis()
    res = client.get("/api/health")
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "unhealthy"
    assert "redis" in res.json()["error"]["message"]


def test_request_id_header_is_set_and_echoed(client):
    assert client.get("/api/health").headers["X-Request-ID"]
    res = client.get("/api/health", headers={"X-Request-ID": "abc-123"})
    assert res.headers["X-Request-ID"] == "abc-123"


def test_extensions_enabled(migrated_db):
    from sqlalchemy import text

    from app.core.db import engine

    with engine.connect() as conn:
        names = set(conn.scalars(text("SELECT extname FROM pg_extension")))
    assert {"pgcrypto", "pg_trgm", "citext"} <= names
