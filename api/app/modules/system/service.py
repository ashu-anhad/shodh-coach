import structlog
from redis import Redis
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import AppError

log = structlog.get_logger()


def check_health(db: Session, redis: Redis) -> None:
    """Raise `AppError(503)` if the database or Redis is unreachable."""
    failed: list[str] = []
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        log.warning("health_db_failed", error=str(exc))
        failed.append("database")
    try:
        redis.ping()
    except Exception as exc:
        log.warning("health_redis_failed", error=str(exc))
        failed.append("redis")
    if failed:
        raise AppError("unhealthy", f"Unavailable: {', '.join(failed)}.", 503)
