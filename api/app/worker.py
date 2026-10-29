import pkgutil

from celery import Celery

from app import modules
from app.core.config import settings
from app.core.logging import configure_logging
from app.core.sentry import init_sentry

configure_logging()
init_sentry("worker")

celery_app = Celery("one_academy", broker=settings.REDIS_URL)
celery_app.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    worker_hijack_root_logger=False,
    broker_connection_retry_on_startup=True,
    task_always_eager=settings.ENV == "test",
    task_eager_propagates=True,
    beat_schedule={},
)

# Each module registers its tasks in `app/modules/<module>/tasks.py`.
celery_app.autodiscover_tasks(
    [f"app.modules.{m.name}" for m in pkgutil.iter_modules(modules.__path__) if m.ispkg]
)


@celery_app.task(name="system.ping")
def ping() -> str:
    """Liveness check for the worker; safe to run any number of times."""
    return "pong"
