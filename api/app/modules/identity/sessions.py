"""Redis-backed sessions with a concurrent-login limit (FR-AUTH-10, BR-05).

Redis keys:
  sess:{session_id}     hash: user_id, created_at, last_seen_at, ip, user_agent (30 days, sliding)
  user_sess:{user_id}   sorted set of session ids scored by created_at
"""

import hashlib
import time
import uuid
from dataclasses import dataclass

from redis import Redis
from starlette.responses import Response

from app.core.config import settings
from app.core.security import new_token

SESSION_COOKIE = "oa_session"
LAST_SEEN_THROTTLE_S = 60


def _ttl_s() -> int:
    return settings.SESSION_TTL_DAYS * 24 * 3600


def _sess_key(session_id: str) -> str:
    return f"sess:{session_id}"


def _user_key(user_id: uuid.UUID | str) -> str:
    return f"user_sess:{user_id}"


def public_id(session_id: str) -> str:
    """Stable id safe to show the owner: it can't be used as the session cookie."""
    return hashlib.sha256(session_id.encode()).hexdigest()[:16]


@dataclass
class SessionData:
    id: str
    user_id: uuid.UUID
    created_at: float
    last_seen_at: float
    ip: str
    user_agent: str


def _from_hash(session_id: str, data: dict[str, str]) -> SessionData:
    return SessionData(
        id=session_id,
        user_id=uuid.UUID(data["user_id"]),
        created_at=float(data["created_at"]),
        last_seen_at=float(data["last_seen_at"]),
        ip=data.get("ip", ""),
        user_agent=data.get("user_agent", ""),
    )


def _prune(redis: Redis, user_id: uuid.UUID | str) -> list[str]:
    """Drop ids of expired sessions from the user's set; return the live ids, oldest first."""
    ids = redis.zrange(_user_key(user_id), 0, -1)
    live = []
    for session_id in ids:
        if redis.exists(_sess_key(session_id)):
            live.append(session_id)
        else:
            redis.zrem(_user_key(user_id), session_id)
    return live


def create_session(redis: Redis, user_id: uuid.UUID, ip: str, user_agent: str) -> str:
    """Create a session and evict the oldest ones beyond `MAX_CONCURRENT_SESSIONS`."""
    session_id = new_token(32)
    now = time.time()
    pipe = redis.pipeline()
    pipe.hset(
        _sess_key(session_id),
        mapping={
            "user_id": str(user_id),
            "created_at": now,
            "last_seen_at": now,
            "ip": ip,
            "user_agent": user_agent[:300],
        },
    )
    pipe.expire(_sess_key(session_id), _ttl_s())
    pipe.zadd(_user_key(user_id), {session_id: now})
    pipe.execute()

    live = _prune(redis, user_id)
    for old in live[: max(0, len(live) - settings.MAX_CONCURRENT_SESSIONS)]:
        destroy_session(redis, old)
    return session_id


def load_session(redis: Redis, session_id: str) -> SessionData | None:
    """Return the session and slide its expiry; `last_seen_at` is written at most once a minute."""
    data = redis.hgetall(_sess_key(session_id))
    if not data:
        return None
    session = _from_hash(session_id, data)
    now = time.time()
    pipe = redis.pipeline()
    pipe.expire(_sess_key(session_id), _ttl_s())
    if now - session.last_seen_at >= LAST_SEEN_THROTTLE_S:
        pipe.hset(_sess_key(session_id), "last_seen_at", now)
        session.last_seen_at = now
    pipe.execute()
    return session


def destroy_session(redis: Redis, session_id: str) -> None:
    user_id = redis.hget(_sess_key(session_id), "user_id")
    pipe = redis.pipeline()
    pipe.delete(_sess_key(session_id))
    if user_id:
        pipe.zrem(_user_key(user_id), session_id)
    pipe.execute()


def destroy_all_sessions(redis: Redis, user_id: uuid.UUID, keep: str | None = None) -> int:
    """End every session of a user (optionally keeping one). Returns how many were ended."""
    ended = 0
    for session_id in redis.zrange(_user_key(user_id), 0, -1):
        if session_id != keep:
            destroy_session(redis, session_id)
            ended += 1
    return ended


def list_sessions(redis: Redis, user_id: uuid.UUID) -> list[SessionData]:
    sessions = []
    for session_id in _prune(redis, user_id):
        data = redis.hgetall(_sess_key(session_id))
        if data:
            sessions.append(_from_hash(session_id, data))
    return sessions


def set_session_cookie(response: Response, session_id: str) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        session_id,
        max_age=_ttl_s(),
        path="/",
        secure=not settings.is_local,
        httponly=True,
        samesite="lax",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE,
        path="/",
        secure=not settings.is_local,
        httponly=True,
        samesite="lax",
    )
