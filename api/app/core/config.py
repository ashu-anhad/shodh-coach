from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings, read from environment variables and `api/.env`."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=True)

    ENV: Literal["local", "test", "staging", "production"] = "local"
    DATABASE_URL: str = "postgresql+psycopg://oa:oa@localhost:5433/one_academy"
    REDIS_URL: str = "redis://localhost:6379/0"
    SECRET_KEY: str = "change-me"
    APP_BASE_URL: str = "http://localhost:5173"
    SENTRY_DSN: str = ""

    AWS_REGION: str = "ap-south-1"
    S3_PRIVATE_BUCKET: str = "oa-private"
    S3_ENDPOINT_URL: str = ""
    SES_FROM_EMAIL: str = "no-reply@localhost"

    MUX_TOKEN_ID: str = ""
    MUX_TOKEN_SECRET: str = ""
    MUX_SIGNING_KEY_ID: str = ""
    MUX_SIGNING_PRIVATE_KEY: str = ""
    MUX_WEBHOOK_SECRET: str = ""

    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

    PAYMENT_PROVIDER: Literal["mock", "razorpay"] = "mock"
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""

    GITHUB_DISPATCH_TOKEN: str = ""
    SCAN_UPLOADS: bool = True
    MAINTENANCE_MODE: bool = False

    # Sessions and accounts (module 02)
    MAX_CONCURRENT_SESSIONS: int = 2
    SESSION_TTL_DAYS: int = 30
    # Version stamped on consent rows; bump when a policy's text changes.
    POLICY_VERSION: str = "2026-10-30"
    # First super admin, created by `make seed` (password printed once).
    SEED_ADMIN_EMAIL: str = ""
    SEED_ADMIN_NAME: str = "Super Admin"

    # Local mail: until module 10 (notifications), local mail goes to Mailpit over SMTP.
    SMTP_HOST: str = "localhost"
    SMTP_PORT: int = 1025

    @model_validator(mode="after")
    def _require_real_secret(self) -> "Settings":
        if self.ENV in ("staging", "production") and self.SECRET_KEY in ("", "change-me"):
            raise ValueError("SECRET_KEY must be set in staging and production")
        return self

    @property
    def is_local(self) -> bool:
        return self.ENV in ("local", "test")


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
