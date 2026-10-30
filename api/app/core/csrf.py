"""Double-submit CSRF protection for cookie sessions (SEC-04).

Every unsafe request under `/api` must carry an `X-CSRF-Token` header equal to the `oa_csrf` cookie.
The cookie is readable by JavaScript (that's the point of double-submit) and is handed out on the
first response a browser gets, so the web client always has one before its first POST. Webhooks are
exempt: they authenticate with provider signatures instead.
"""

import hmac

from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import Request
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings
from app.core.errors import error_response
from app.core.security import new_token

CSRF_COOKIE = "oa_csrf"
CSRF_HEADER = "x-csrf-token"
CSRF_MAX_AGE_S = 30 * 24 * 3600
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
API_PREFIX = "/api"
EXEMPT_PREFIXES = (f"{API_PREFIX}/webhooks/",)


def set_csrf_cookie(response: Response, token: str | None = None) -> str:
    """Set `oa_csrf` on a response (also used to rotate it at login). Returns the token."""
    token = token or new_token(24)
    response.set_cookie(
        CSRF_COOKIE,
        token,
        max_age=CSRF_MAX_AGE_S,
        path="/",
        secure=not settings.is_local,
        httponly=False,
        samesite="lax",
    )
    return token


class CSRFMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith(API_PREFIX):
            await self.app(scope, receive, send)
            return

        request = Request(scope)
        cookie = request.cookies.get(CSRF_COOKIE)

        if scope["method"] in UNSAFE_METHODS and not scope["path"].startswith(EXEMPT_PREFIXES):
            header = Headers(scope=scope).get(CSRF_HEADER)
            if not cookie or not header or not hmac.compare_digest(cookie, header):
                response = error_response(
                    403,
                    "csrf_failed",
                    "Your session could not be verified. Reload the page and try again.",
                )
                if not cookie:
                    set_csrf_cookie(response)
                await response(scope, receive, send)
                return

        if cookie:
            await self.app(scope, receive, send)
            return

        # First visit: issue the cookie on whatever response this request produces.
        fresh = new_token(24)

        async def send_with_cookie(message: Message) -> None:
            if message["type"] == "http.response.start":
                already = any(
                    v.startswith(f"{CSRF_COOKIE}=".encode())
                    for k, v in message["headers"]
                    if k.lower() == b"set-cookie"
                )
                if not already:
                    carrier = Response()
                    set_csrf_cookie(carrier, fresh)
                    headers = MutableHeaders(scope=message)
                    for value in carrier.headers.getlist("set-cookie"):
                        headers.append("set-cookie", value)
            await send(message)

        await self.app(scope, receive, send_with_cookie)
