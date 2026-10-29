from fastapi import FastAPI
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings
from app.core.errors import error_response, register_error_handlers
from app.core.logging import RequestIDMiddleware, configure_logging
from app.core.sentry import init_sentry
from app.modules.system.router import router as system_router

API_PREFIX = "/api"
MAINTENANCE_ALLOWED = (f"{API_PREFIX}/health", f"{API_PREFIX}/webhooks/")


class MaintenanceMiddleware:
    """When `MAINTENANCE_MODE` is on, every route except health and webhooks returns 503."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and settings.MAINTENANCE_MODE
            and not scope["path"].startswith(MAINTENANCE_ALLOWED)
        ):
            response = error_response(
                503, "maintenance", "One Academy is down for maintenance. Please try again soon."
            )
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)


def create_app() -> FastAPI:
    configure_logging()
    init_sentry("api")

    app = FastAPI(
        title="One Academy API",
        version="0.1.0",
        docs_url="/docs",
        redoc_url=None,
        openapi_url=f"{API_PREFIX}/openapi.json",
    )
    register_error_handlers(app)

    # Last added runs first: request ID wraps everything, including maintenance responses.
    # Module 02 adds the session loader here.
    app.add_middleware(MaintenanceMiddleware)
    app.add_middleware(RequestIDMiddleware)

    app.include_router(system_router, prefix=API_PREFIX)
    return app


app = create_app()
