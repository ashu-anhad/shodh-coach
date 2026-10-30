import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints, field_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
# Passwords are checked by `check_password_policy`; here only bound the size so huge bodies are
# rejected before they reach argon2.
Password = Annotated[str, Field(min_length=1, max_length=256)]


class _EmailMixin(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def _normalise(cls, value: str) -> str:
        return value.strip().lower()


class SignupIn(_EmailMixin):
    password: Password
    full_name: Name
    accept_terms: bool
    accept_privacy: bool
    accept_integrity: bool
    marketing_opt_in: bool = False


class LoginIn(_EmailMixin):
    password: Password


class EmailIn(_EmailMixin):
    pass


class TokenIn(BaseModel):
    token: str = Field(min_length=1, max_length=2048)


class ResetPasswordIn(TokenIn):
    new_password: Password


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    email_verified: bool
    roles: list[str]
    permissions: list[str]
    onboarded: bool
    avatar_url: str | None = None
    # True for a new Google user who still has to accept the policies (consent screen).
    consent_required: bool = False


class PatchMeIn(BaseModel):
    full_name: Name | None = None
    avatar_url: Annotated[str, StringConstraints(max_length=500)] | None = None


class ChangePasswordIn(BaseModel):
    # Omitted only by accounts that have no password yet (signed up with Google).
    current_password: Password | None = None
    new_password: Password


class ChangeEmailIn(BaseModel):
    new_email: EmailStr
    current_password: Password | None = None

    @field_validator("new_email")
    @classmethod
    def _normalise(cls, value: str) -> str:
        return value.strip().lower()


class SessionOut(BaseModel):
    id: str
    current: bool
    ip: str
    user_agent: str
    created_at: datetime
    last_seen_at: datetime


class ConsentsOut(BaseModel):
    marketing_opt_in: bool
    policy_version: str
    policies_accepted: bool


class ConsentsIn(BaseModel):
    marketing_opt_in: bool


class AcceptPoliciesIn(BaseModel):
    accept_terms: bool
    accept_privacy: bool
    accept_integrity: bool
    marketing_opt_in: bool = False


class AccountRequestIn(BaseModel):
    type: Literal["data_export", "deletion"]


class AccountRequestOut(BaseModel):
    id: uuid.UUID
    type: str
    status: str
    created_at: datetime
