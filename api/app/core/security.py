"""Password hashing and policy, signed tokens and opaque random tokens."""

import hashlib
import secrets
from functools import lru_cache
from pathlib import Path

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from app.core.config import settings
from app.core.errors import AppError

PASSWORD_MIN_LENGTH = 10
PASSWORD_MAX_LENGTH = (
    128  # argon2 is deliberately slow: don't let a 10 MB "password" tie up a worker
)

_hasher = PasswordHasher()
# Verified against when the user doesn't exist, so login takes the same time either way.
_DUMMY_HASH = _hasher.hash("dummy-password-for-timing-only")

COMMON_PASSWORDS_FILE = (
    Path(__file__).resolve().parent.parent / "modules/identity/common_passwords.txt"
)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """True if `password` matches. Always runs one argon2 verify, even with no stored hash."""
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@lru_cache
def _common_passwords() -> frozenset[str]:
    lines = COMMON_PASSWORDS_FILE.read_text().splitlines()
    return frozenset(
        line.strip().lower() for line in lines if line.strip() and not line.startswith("#")
    )


def check_password_policy(password: str, email: str | None = None) -> None:
    """Raise `AppError(422, "weak_password")` if the password breaks the policy (SEC-02)."""
    if len(password) < PASSWORD_MIN_LENGTH:
        raise AppError(
            "weak_password",
            f"Use at least {PASSWORD_MIN_LENGTH} characters for your password.",
            422,
        )
    if len(password) > PASSWORD_MAX_LENGTH:
        raise AppError(
            "weak_password", f"Use at most {PASSWORD_MAX_LENGTH} characters for your password.", 422
        )
    lowered = password.lower()
    if lowered in _common_passwords():
        raise AppError(
            "weak_password", "That password is too common. Choose a less guessable one.", 422
        )
    if email and lowered in (email.lower(), email.lower().split("@")[0]):
        raise AppError("weak_password", "Your password can't be the same as your email.", 422)


# --- Signed, expiring tokens (email verification, email change) -------------------------------

EMAIL_VERIFY_SALT = "email-verify"
EMAIL_CHANGE_SALT = "email-change"
SIGNED_TOKEN_MAX_AGE_S = 24 * 3600


def _serializer(salt: str) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.SECRET_KEY, salt=salt)


def sign_token(salt: str, payload: dict[str, str]) -> str:
    return _serializer(salt).dumps(payload)


def read_token(salt: str, token: str, max_age_s: int = SIGNED_TOKEN_MAX_AGE_S) -> dict[str, str]:
    """Return the payload, or raise `AppError` (`token_expired` / `invalid_token`)."""
    try:
        data = _serializer(salt).loads(token, max_age=max_age_s)
    except SignatureExpired:
        raise AppError("token_expired", "This link has expired. Request a new one.", 400) from None
    except BadSignature:
        raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400) from None
    if not isinstance(data, dict):
        raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400)
    return data


# --- Opaque random tokens (password reset, session ids, CSRF) ---------------------------------


def new_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """sha256 hex digest: what we store instead of the token itself."""
    return hashlib.sha256(token.encode()).hexdigest()
