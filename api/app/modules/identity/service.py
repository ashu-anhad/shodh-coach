"""Identity business logic. Routers stay thin; everything with a rule in it lives here."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from redis import Redis
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.security import (
    EMAIL_CHANGE_SALT,
    EMAIL_VERIFY_SALT,
    check_password_policy,
    hash_password,
    hash_token,
    needs_rehash,
    new_token,
    read_token,
    sign_token,
    verify_password,
)
from app.modules.identity import audit, mail, permissions
from app.modules.identity.access import clear_access_cache
from app.modules.identity.models import (
    AccountRequest,
    AuthIdentity,
    Consent,
    PasswordResetToken,
    Role,
    User,
)
from app.modules.identity.sessions import destroy_all_sessions

POLICY_TYPES = ("terms", "privacy", "academic_integrity")
LOGIN_FAILURE_LIMIT = 10
LOCKOUT = timedelta(minutes=15)
RESET_TOKEN_TTL = timedelta(hours=1)


def utcnow() -> datetime:
    return datetime.now(UTC)


def invalid_credentials() -> AppError:
    # Same message for "no such email" and "wrong password" so emails can't be probed.
    return AppError("invalid_credentials", "Email or password is incorrect.", 401)


# --- Lookups -----------------------------------------------------------------------------------


def get_user(db: Session, user_id: uuid.UUID) -> User | None:
    return db.get(User, user_id)


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email.strip().lower()))


def _learner_role(db: Session) -> Role:
    role = db.scalar(select(Role).where(Role.code == permissions.LEARNER))
    if role is None:
        raise AppError("not_seeded", "Roles are missing. Run `make seed`.", 500)
    return role


# --- Consents ----------------------------------------------------------------------------------


def _add_consent(
    db: Session, user_id: uuid.UUID, type_: str, granted: bool, ip: str | None, ua: str | None
) -> None:
    db.add(
        Consent(
            user_id=user_id,
            type=type_,
            version=settings.POLICY_VERSION,
            granted=granted,
            ip=ip,
            user_agent=(ua or "")[:300] or None,
        )
    )


def _record_policies(
    db: Session, user_id: uuid.UUID, marketing: bool, ip: str | None, ua: str | None
) -> None:
    for type_ in POLICY_TYPES:
        _add_consent(db, user_id, type_, True, ip, ua)
    _add_consent(db, user_id, "marketing", marketing, ip, ua)


def _require_policies(terms: bool, privacy: bool, integrity: bool) -> None:
    if not (terms and privacy and integrity):
        raise AppError(
            "consent_required",
            "Accept the Terms, the Privacy Policy and the Academic Integrity Policy to continue.",
            422,
        )


def consent_required(db: Session, user_id: uuid.UUID) -> bool:
    """True while the user hasn't accepted all three policies (new Google sign-ups)."""
    accepted = set(
        db.scalars(
            select(Consent.type).where(
                Consent.user_id == user_id,
                Consent.type.in_(POLICY_TYPES),
                Consent.granted.is_(True),
            )
        )
    )
    return not set(POLICY_TYPES) <= accepted


def marketing_opt_in(db: Session, user_id: uuid.UUID) -> bool:
    latest = db.scalar(
        select(Consent.granted)
        .where(Consent.user_id == user_id, Consent.type == "marketing")
        .order_by(Consent.created_at.desc())
        .limit(1)
    )
    return bool(latest)


def set_marketing_opt_in(
    db: Session, user: User, value: bool, ip: str | None, ua: str | None
) -> None:
    _add_consent(db, user.id, "marketing", value, ip, ua)
    db.commit()


def accept_policies(
    db: Session,
    user: User,
    terms: bool,
    privacy: bool,
    integrity: bool,
    marketing: bool,
    ip: str | None,
    ua: str | None,
) -> None:
    _require_policies(terms, privacy, integrity)
    _record_policies(db, user.id, marketing, ip, ua)
    db.commit()


# --- Signup and email verification -------------------------------------------------------------


def signup(
    db: Session,
    *,
    email: str,
    password: str,
    full_name: str,
    accept_terms: bool,
    accept_privacy: bool,
    accept_integrity: bool,
    marketing_opt_in: bool,
    ip: str | None,
    ua: str | None,
) -> User:
    _require_policies(accept_terms, accept_privacy, accept_integrity)
    check_password_policy(password, email)
    if get_user_by_email(db, email):
        raise AppError("email_taken", "An account with this email already exists.", 409)

    user = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password(password),
        roles=[_learner_role(db)],
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:  # lost a race with another signup for the same email
        db.rollback()
        raise AppError("email_taken", "An account with this email already exists.", 409) from None
    _record_policies(db, user.id, marketing_opt_in, ip, ua)
    db.commit()
    send_verification(user)
    return user


def send_verification(user: User) -> None:
    token = sign_token(EMAIL_VERIFY_SALT, {"uid": str(user.id), "email": user.email})
    mail.send_verification_email(user.email, user.full_name, token)


def resend_verification(db: Session, email: str) -> None:
    """Always silent to the caller (the route answers 200 either way)."""
    user = get_user_by_email(db, email)
    if user and user.status == "active" and not user.email_verified:
        send_verification(user)


def confirm_email_token(db: Session, redis: Redis, token: str) -> User:
    """Handle a link from either a verification or an email-change message."""
    try:
        data = read_token(EMAIL_VERIFY_SALT, token)
        kind = "verify"
    except AppError as exc:
        if exc.code == "token_expired":
            raise
        data = read_token(EMAIL_CHANGE_SALT, token)
        kind = "change"

    user = get_user(db, uuid.UUID(data["uid"]))
    if user is None or user.status != "active":
        raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400)

    if kind == "verify":
        if user.email != data["email"]:  # the address changed after this link was sent
            raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400)
        if user.email_verified_at is None:
            user.email_verified_at = utcnow()
            db.commit()
        return user

    new_email = data["new_email"]
    other = get_user_by_email(db, new_email)
    if other and other.id != user.id:
        raise AppError("email_taken", "An account with this email already exists.", 409)
    if user.email != new_email:
        before = {"email": user.email}
        user.email = new_email
        user.email_verified_at = utcnow()
        audit.record(
            db, user.id, "user.email_changed", "user", user.id, before, {"email": new_email}
        )
        db.commit()
    return user


# --- Login -------------------------------------------------------------------------------------


def login(db: Session, email: str, password: str) -> User:
    user = get_user_by_email(db, email)
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        wait = max(1, int((user.locked_until - now).total_seconds()))
        raise AppError(
            "login_locked",
            "Too many failed attempts. Try again in a few minutes.",
            429,
            headers={"Retry-After": str(wait)},
        )

    # Always one argon2 verification, even for unknown emails, so timing doesn't leak existence.
    ok = verify_password(user.password_hash if user else None, password)
    if user is None or not ok or user.status == "deleted":
        if user is not None and not ok:
            user.failed_login_count += 1
            if user.failed_login_count >= LOGIN_FAILURE_LIMIT:
                user.locked_until = now + LOCKOUT
                user.failed_login_count = 0
            db.commit()
        raise invalid_credentials()

    if user.status == "blocked":
        raise AppError("account_blocked", "Your account is blocked. Contact support.", 403)

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    if user.password_hash and needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    db.commit()
    return user


# --- Password reset and change -----------------------------------------------------------------


def start_password_reset(db: Session, email: str) -> None:
    """Always silent to the caller (the route answers 200 either way)."""
    user = get_user_by_email(db, email)
    if user is None or user.status != "active":
        return
    now = utcnow()
    db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=now)
    )
    token = new_token(32)
    db.add(
        PasswordResetToken(
            user_id=user.id, token_hash=hash_token(token), expires_at=now + RESET_TOKEN_TTL
        )
    )
    db.commit()
    mail.send_password_reset_email(user.email, user.full_name, token)


def reset_password(db: Session, redis: Redis, token: str, new_password: str, request: Any) -> None:
    row = db.scalar(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == hash_token(token))
        .with_for_update()
    )
    now = utcnow()
    if row is None or row.used_at is not None:
        raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400)
    if row.expires_at < now:
        raise AppError("token_expired", "This link has expired. Request a new one.", 400)
    user = get_user(db, row.user_id)
    if user is None or user.status != "active":
        raise AppError("invalid_token", "This link isn't valid. Request a new one.", 400)

    # Check the policy before spending the token, so a weak password can be corrected.
    check_password_policy(new_password, user.email)
    user.password_hash = hash_password(new_password)
    user.failed_login_count = 0
    user.locked_until = None
    row.used_at = now
    audit.record(db, user.id, "user.password_reset", "user", user.id, request=request)
    db.commit()
    destroy_all_sessions(redis, user.id)


def change_password(
    db: Session, redis: Redis, user: User, current: str | None, new: str, keep_session: str | None
) -> None:
    if user.password_hash is not None and not verify_password(user.password_hash, current or ""):
        raise AppError("invalid_credentials", "Your current password is incorrect.", 400)
    check_password_policy(new, user.email)
    user.password_hash = hash_password(new)
    db.commit()
    destroy_all_sessions(redis, user.id, keep=keep_session)  # sign out every other device


def request_email_change(db: Session, user: User, new_email: str, current: str | None) -> None:
    if user.password_hash is not None and not verify_password(user.password_hash, current or ""):
        raise AppError("invalid_credentials", "Your current password is incorrect.", 400)
    if new_email == user.email:
        raise AppError("same_email", "That is already your email.", 400)
    if get_user_by_email(db, new_email):
        raise AppError("email_taken", "An account with this email already exists.", 409)
    token = sign_token(EMAIL_CHANGE_SALT, {"uid": str(user.id), "new_email": new_email})
    mail.send_email_change_email(new_email, user.full_name, token)


# --- Profile and account requests --------------------------------------------------------------


def update_profile(db: Session, user: User, fields: dict[str, Any]) -> User:
    for key in ("full_name", "avatar_url"):
        if key in fields:
            setattr(user, key, fields[key])
    db.commit()
    return user


def create_account_request(db: Session, user: User, type_: str, request: Any) -> AccountRequest:
    existing = db.scalar(
        select(AccountRequest).where(
            AccountRequest.user_id == user.id,
            AccountRequest.type == type_,
            AccountRequest.status == "open",
        )
    )
    if existing:
        return existing
    req = AccountRequest(user_id=user.id, type=type_)
    db.add(req)
    db.flush()
    audit.record(
        db,
        user.id,
        "account_request.created",
        "account_request",
        req.id,
        after={"type": type_},
        request=request,
    )
    db.commit()
    return req


def list_account_requests(db: Session, user: User) -> list[AccountRequest]:
    return list(
        db.scalars(
            select(AccountRequest)
            .where(AccountRequest.user_id == user.id)
            .order_by(AccountRequest.created_at.desc())
        )
    )


# --- Roles -------------------------------------------------------------------------------------


def grant_role(
    db: Session,
    redis: Redis,
    actor_id: uuid.UUID | None,
    user: User,
    role_code: str,
    request: Any = None,
) -> None:
    role = db.scalar(select(Role).where(Role.code == role_code))
    if role is None:
        raise AppError("unknown_role", "That role doesn't exist.", 404)
    if role in user.roles:
        return
    before = sorted(r.code for r in user.roles)
    user.roles.append(role)
    audit.record(
        db, actor_id, "user.role_granted", "user", user.id,
        {"roles": before}, {"roles": sorted([*before, role_code])}, request,
    )  # fmt: skip
    db.commit()
    clear_access_cache(redis, user.id)


def revoke_role(
    db: Session,
    redis: Redis,
    actor_id: uuid.UUID | None,
    user: User,
    role_code: str,
    request: Any = None,
) -> None:
    role = next((r for r in user.roles if r.code == role_code), None)
    if role is None:
        return
    before = sorted(r.code for r in user.roles)
    user.roles.remove(role)
    audit.record(
        db, actor_id, "user.role_removed", "user", user.id,
        {"roles": before}, {"roles": [c for c in before if c != role_code]}, request,
    )  # fmt: skip
    db.commit()
    clear_access_cache(redis, user.id)


# --- Google ------------------------------------------------------------------------------------


def login_with_google(db: Session, claims: dict[str, Any]) -> tuple[User, bool]:
    """Find, link or create the user for a verified Google identity. Returns (user, is_new)."""
    subject = claims.get("sub")
    email = (claims.get("email") or "").strip().lower()
    if not subject or not email:
        raise AppError("google_failed", "Google didn't share your email address.", 400)
    if not claims.get("email_verified"):
        raise AppError("google_email_unverified", "Verify your Google email address first.", 400)

    identity = db.scalar(
        select(AuthIdentity).where(
            AuthIdentity.provider == "google", AuthIdentity.provider_subject == subject
        )
    )
    if identity:
        user = get_user(db, identity.user_id)
        assert user is not None  # FK guarantees it
        is_new = False
    else:
        user = get_user_by_email(db, email)
        is_new = user is None
        if user is None:
            user = User(
                email=email,
                full_name=(claims.get("name") or email.split("@")[0])[:200],
                avatar_url=claims.get("picture"),
                email_verified_at=utcnow(),
                roles=[_learner_role(db)],
            )
            db.add(user)
            db.flush()
        elif user.email_verified_at is None:
            user.email_verified_at = utcnow()  # Google verified this address
        db.add(
            AuthIdentity(user_id=user.id, provider="google", provider_subject=subject, email=email)
        )

    if user.status == "blocked":
        raise AppError("account_blocked", "Your account is blocked. Contact support.", 403)
    if user.status == "deleted":
        raise invalid_credentials()
    user.last_login_at = utcnow()
    db.commit()
    return user, is_new
