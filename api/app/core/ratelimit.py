"""Redis fixed-window rate limiting (SEC-10).

Two entry points: `rate_limit_ip(...)` is a dependency for limits keyed on the client IP, and
`check_rate_limit(...)` is called from a handler when the key comes from the request body (e.g. the
email on login), which a dependency can't read without consuming the body.
"""

import math
import time
from collections.abc import Callable

from fastapi import Depends, Request
from redis import Redis

from app.core.errors import AppError
from app.core.redis import get_redis


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def check_rate_limit(redis: Redis, bucket: str, key: str, limit: int, window_s: int) -> None:
    """Count one hit for (`bucket`, `key`); past `limit`, raise 429 with `Retry-After`."""
    now = time.time()
    window = int(now // window_s)
    redis_key = f"rl:{bucket}:{key}:{window}"
    pipe = redis.pipeline()
    pipe.incr(redis_key)
    pipe.expire(redis_key, window_s)
    hits = int(pipe.execute()[0])
    if hits > limit:
        retry_after = max(1, math.ceil(window_s - (now % window_s)))
        raise AppError(
            "rate_limited",
            "Too many attempts. Please wait a little and try again.",
            429,
            headers={"Retry-After": str(retry_after)},
        )


def rate_limit_ip(bucket: str, limit: int, window_s: int) -> Callable[..., None]:
    """Dependency factory: at most `limit` requests per `window_s` seconds per client IP."""

    def dependency(request: Request, redis: Redis = Depends(get_redis)) -> None:
        check_rate_limit(redis, bucket, client_ip(request), limit, window_s)

    return dependency
