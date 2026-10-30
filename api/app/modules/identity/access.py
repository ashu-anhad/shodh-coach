"""A user's roles and permissions, cached in Redis for 5 minutes (cleared when roles change)."""

import json
import uuid
from dataclasses import dataclass

from redis import Redis

from app.modules.identity.models import User

ACCESS_TTL_S = 300


@dataclass(frozen=True)
class Access:
    roles: list[str]
    permissions: list[str]


def _key(user_id: uuid.UUID | str) -> str:
    return f"perm:{user_id}"


def load_access(redis: Redis, user: User) -> Access:
    cached = redis.get(_key(user.id))
    if cached:
        data = json.loads(cached)
        return Access(roles=data["roles"], permissions=data["permissions"])
    roles = sorted(role.code for role in user.roles)
    permissions = sorted({perm.code for role in user.roles for perm in role.permissions})
    redis.set(
        _key(user.id), json.dumps({"roles": roles, "permissions": permissions}), ex=ACCESS_TTL_S
    )
    return Access(roles=roles, permissions=permissions)


def clear_access_cache(redis: Redis, user_id: uuid.UUID | str) -> None:
    redis.delete(_key(user_id))
