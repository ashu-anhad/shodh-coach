import sentry_sdk
from sentry_sdk.integrations.celery import CeleryIntegration
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration

from app.core.config import settings


def init_sentry(component: str) -> bool:
    """Initialise Sentry when `SENTRY_DSN` is set. Returns whether it was enabled."""
    if not settings.SENTRY_DSN:
        return False
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.ENV,
        integrations=[StarletteIntegration(), FastApiIntegration(), CeleryIntegration()],
        traces_sample_rate=0.1 if settings.ENV == "production" else 1.0,
        send_default_pii=False,
    )
    sentry_sdk.set_tag("component", component)
    return True
